#pragma once
#include <cstddef>
#include <cstdint>
#include <vector>

namespace zia {
// One Draco-compressed mesh inside a tile's binary part: where it is, and its attribute IDs (colour -1 = none)
struct Spec { int32_t offset, length, position, normal, color; };

// Unpacks a tile's meshes into buffers the graphics chip can use as they are. Positions are measured from
// (cx, 0, cz), so they fit 16 bits. Layout, all little-endian: u32 meshes, f32 scale, then for each mesh
// seven u32: vertices, indices, 1 if indices are 32-bit, and the byte offsets of positions (snorm16x4),
// normals (snorm8x4), colours (unorm8x4) and indices. Empty if anything in the tile is not right.
std::vector<uint8_t> unpack(const uint8_t *bin, size_t size, const std::vector<Spec> &specs, double cx, double cz);
}
