"""Turns the maps an app has downloaded into old ones, for the test that a new Zia brings the new map (trial-emulator.sh).

age-map.py FOLDER: what was copied from the phone, maps.json and maps/. Every file of Singapore's map gets another
checksum and the map an old date, and its stations are taken out, so that only a real download can bring them back.
"""
import json
import os
import sys
import zipfile

OLD = "2026.12.01-1"
root = sys.argv[1]
state = json.load(open(f"{root}/maps.json"))
c = state["countries"]["SG"]
assert c.get("version") and not c.get("next"), c
m = json.load(open(f"{root}/maps/SG.{c['version']}.json"))
for a in m["archives"]:
    new = a["sha256"][::-1]
    if a["sha256"] in state["blocks"]:
        path, to = (f"{root}/maps/{s}.zip" for s in (a["sha256"], new))
        with zipfile.ZipFile(path) as z, zipfile.ZipFile(to, "w") as out:
            for n in z.namelist():
                b = z.read(n)
                if n == "index.json":
                    index = json.loads(b)
                    for t in index["tiles"]:
                        t.pop("stations", None)
                    b = json.dumps(index)
                out.writestr(n, b)
        os.remove(path)
        a["bytes"] = os.path.getsize(to)
        state["blocks"][new] = {**state["blocks"].pop(a["sha256"]), "bytes": a["bytes"]}
    a["sha256"] = new
os.remove(f"{root}/maps/SG.{c['version']}.json")
m["version"] = c["version"] = OLD
state["queue"] = []
json.dump(m, open(f"{root}/maps/SG.{OLD}.json", "w"))
json.dump(state, open(f"{root}/maps.json", "w"))
print("Singapore's map is now of", OLD)
