# zia-draco

Unpacks a map tile's Draco meshes off the JavaScript thread, straight into buffers for the graphics chip.
In JavaScript this takes seconds a tile (Hermes has no WebAssembly); here it takes milliseconds.

- `cpp/unpack.*`: ours, shared by Android and iPhone. The browser version is `src/map/draco.ts`; both give identical bytes.
- `cpp/draco/`: the decoder's part of [Google Draco](https://github.com/google/draco) 1.5.7, unchanged (Apache 2.0, see its LICENSE).
