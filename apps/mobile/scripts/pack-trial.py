"""Pack decoded street tiles into the speed trial's one-file format.

usage: pack-trial.py TILES_DIR OUT.bin   (TILES_DIR holds street.json and tiles/*.glb without Draco)

File: u32 header length, JSON header padded to 4 bytes, then the buffers. Per tile and material:
positions int16x4 (snorm, one scale per tile), normals int8x4, colours uint8x4, indices u16 or u32.
Axes follow the packs: x east, y up, z south, metres from the middle of the area.
"""
import json, os, struct, sys
import numpy as np

src, out = sys.argv[1:]
index = json.load(open(f"{src}/street.json"))
tiles = index["tiles"]
size = index["tile"]
cx = (min(t["x"] for t in tiles) + max(t["x"] for t in tiles) + size) / 2
cy = (min(t["y"] for t in tiles) + max(t["y"] for t in tiles) + size) / 2
TYPE = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
COLS = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}
blob, meshes, trees = bytearray(), [], []


def put(a):
    while len(blob) % 4:
        blob.append(0)
    at = len(blob)
    blob.extend(a.tobytes())
    return at


for t in tiles:
    b = open(f"{src}/tiles/{t['file']}", "rb").read()
    n = struct.unpack_from("<I", b, 12)[0]
    g = json.loads(b[20:20 + n])
    data = b[28 + n:]

    def read(i):
        a = g["accessors"][i]
        v = g["bufferViews"][a["bufferView"]]
        dt, c = np.dtype(TYPE[a["componentType"]]), COLS[a["type"]]
        o = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = v.get("byteStride", dt.itemsize * c)
        return np.ndarray((a["count"], c), dt, data, o, (stride, dt.itemsize)).copy()

    parts = [(g["materials"][p["material"]]["name"], p) for m in g["meshes"] for p in m["primitives"]]
    pos = [read(p["attributes"]["POSITION"]) for _, p in parts]
    mid = np.array([t["x"] + size / 2, 0, -(t["y"] + size / 2)])  # packs use country-wide metres
    pos = [q.astype("f8") - mid for q in pos]
    half = float(max(np.abs(p).max() for p in pos))
    for (name, p), q in zip(parts, pos):
        k = len(q)
        ip = np.zeros((k, 4), "<i2"); ip[:, :3] = np.round(q / half * 32767)
        nr = np.zeros((k, 4), "i1"); nr[:, :3] = np.round(read(p["attributes"]["NORMAL"]) * 127)
        col = np.full((k, 4), 255, "u1")
        if "COLOR_0" in p["attributes"]:
            c = read(p["attributes"]["COLOR_0"])
            col[:, :c.shape[1]] = np.round(c / np.iinfo(c.dtype).max * 255) if c.dtype.kind == "u" else np.round(c * 255)
        idx = read(p["indices"]).ravel().astype("<u2" if k < 65536 else "<u4")
        meshes.append({"m": name, "v": k, "n": len(idx), "wide": k >= 65536, "s": half,
                       "at": [t["x"] + size / 2 - cx, cy - t["y"] - size / 2],
                       "p": put(ip), "nr": put(nr), "c": put(col), "i": put(idx)})
    trees += [[round(x - cx, 1), round(cy - y, 1), s] for x, y, s in t.get("trees", [])]

while len(blob) % 4:
    blob.append(0)
head = json.dumps({"meshes": meshes, "trees": trees}, separators=(",", ":")).encode()
head += b" " * (-len(head) % 4)
open(out, "wb").write(struct.pack("<I", len(head)) + head + blob)
print(os.path.basename(out), len(meshes), "meshes", len(trees), "trees", round(os.path.getsize(out) / 1e6, 1), "MB")
