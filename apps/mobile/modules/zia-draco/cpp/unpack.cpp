#include "unpack.h"

#include <cmath>
#include <cstring>
#include <memory>

#include "draco/compression/decode.h"

namespace zia {
namespace {
constexpr uint32_t MAX_POINTS = 4'000'000;

template <typename T> void put(std::vector<uint8_t> &out, size_t at, T v) { std::memcpy(out.data() + at, &v, sizeof v); }

size_t room(std::vector<uint8_t> &out, size_t bytes) {
  const size_t at = (out.size() + 3) & ~size_t(3);
  out.resize(at + bytes);
  return at;
}

int8_t snorm8(float v) { return int8_t(std::lround(std::fmin(1.f, std::fmax(-1.f, v)) * 127)); }
// Colours are stored as whole numbers, not always marked as standing for 0 to 1: the largest number of each type
float most(const draco::PointAttribute *a) {
  if (!a || a->normalized()) return 1;
  return a->data_type() == draco::DT_UINT8 ? 255 : a->data_type() == draco::DT_UINT16 ? 65535 : 1;
}

uint8_t unorm8(float v) { return uint8_t(std::lround(std::fmin(1.f, std::fmax(0.f, v)) * 255)); }
}

std::vector<uint8_t> unpack(const uint8_t *bin, size_t size, const std::vector<Spec> &specs, double cx, double cz) {
  std::vector<std::unique_ptr<draco::Mesh>> meshes;
  float half = 1e-3f;
  for (const Spec &s : specs) {
    if (s.offset < 0 || s.length <= 0 || size_t(s.offset) + size_t(s.length) > size) return {};
    draco::DecoderBuffer buffer;
    buffer.Init(reinterpret_cast<const char *>(bin) + s.offset, size_t(s.length));
    draco::Decoder decoder;
    auto got = decoder.DecodeMeshFromBuffer(&buffer);
    if (!got.ok()) return {};
    std::unique_ptr<draco::Mesh> m = std::move(got).value();
    const auto *pos = m->GetAttributeByUniqueId(s.position);
    if (!pos || !m->GetAttributeByUniqueId(s.normal) || !m->num_points() || m->num_points() > MAX_POINTS) return {};
    for (draco::AttributeValueIndex i(0); i < pos->size(); ++i) {
      float p[3];
      if (!pos->ConvertValue<float, 3>(i, p)) return {};
      half = std::fmax(half, float(std::fmax(std::fmax(std::fabs(p[0] - cx), std::fabs(p[1])), std::fabs(p[2] - cz))));
    }
    meshes.push_back(std::move(m));
  }
  if (!std::isfinite(half)) return {};

  std::vector<uint8_t> out(8 + meshes.size() * 28);
  put(out, 0, uint32_t(meshes.size()));
  put(out, 4, half);
  for (size_t k = 0; k < meshes.size(); k++) {
    const draco::Mesh &m = *meshes[k];
    const uint32_t points = m.num_points();
    const uint32_t indices = m.num_faces() * 3;
    const bool wide = points > 65535;
    const size_t p = room(out, points * 8), n = room(out, points * 4), c = room(out, points * 4);
    const size_t x = room(out, size_t(indices) * (wide ? 4 : 2));
    const auto *pos = m.GetAttributeByUniqueId(specs[k].position);
    const auto *nrm = m.GetAttributeByUniqueId(specs[k].normal);
    const auto *col = specs[k].color < 0 ? nullptr : m.GetAttributeByUniqueId(specs[k].color);
    const float top = most(col);
    auto *op = reinterpret_cast<int16_t *>(out.data() + p);
    auto *on = reinterpret_cast<int8_t *>(out.data() + n);
    uint8_t *oc = out.data() + c;
    for (uint32_t i = 0; i < points; i++) {
      const draco::PointIndex at(i);
      float v[4] = {0, 0, 0, 1};
      if (!pos->ConvertValue<float, 3>(pos->mapped_index(at), v)) return {};
      op[i * 4] = int16_t(std::lround((v[0] - cx) / half * 32767));
      op[i * 4 + 1] = int16_t(std::lround(v[1] / half * 32767));
      op[i * 4 + 2] = int16_t(std::lround((v[2] - cz) / half * 32767));
      if (!nrm->ConvertValue<float, 3>(nrm->mapped_index(at), v)) return {};
      for (int a = 0; a < 3; a++) on[i * 4 + a] = snorm8(v[a]);
      v[0] = v[1] = v[2] = 1;
      if (col && !col->ConvertValue<float, 4>(col->mapped_index(at), v)) return {};
      for (int a = 0; a < 3; a++) oc[i * 4 + a] = col ? unorm8(v[a] / top) : 255;
      oc[i * 4 + 3] = 255;
    }
    for (uint32_t f = 0; f < m.num_faces(); f++) {
      const auto &face = m.face(draco::FaceIndex(f));
      for (int a = 0; a < 3; a++) {
        const uint32_t v = face[a].value();
        if (v >= points) return {};
        if (wide) put(out, x + (size_t(f) * 3 + a) * 4, v);
        else put(out, x + (size_t(f) * 3 + a) * 2, uint16_t(v));
      }
    }
    const uint32_t head[7] = {points, indices, wide ? 1u : 0u, uint32_t(p), uint32_t(n), uint32_t(c), uint32_t(x)};
    std::memcpy(out.data() + 8 + k * 28, head, sizeof head);
  }
  return out;
}
}
