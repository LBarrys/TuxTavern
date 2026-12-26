#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>

namespace pmjs {
enum class CanvasComposite {
  sourceOver, sourceIn, sourceOut, sourceAtop, destinationOver, destinationIn,
  destinationOut, destinationAtop, lighter, copy, xorOp, multiply, screen,
  overlay, darken, lighten, colorDodge, colorBurn, hardLight, softLight,
  difference, exclusion, hue, saturation, color, luminosity
};

CanvasComposite canvasComposite(std::string_view name);
bool canvasCompositeClearsOutside(CanvasComposite operation);
// Source is premultiplied RGBA in byte units; destination is owned BGRA8.
void compositeCanvasPixel(std::uint8_t* destination, const std::array<double, 4>& source,
                          CanvasComposite operation, bool skiaCoverageRounding = false);
// 'lighter' with whole-byte premultiplied RGBA: the same bytes as compositeCanvasPixel, faster.
inline void addCanvasPixel(std::uint8_t* destination, unsigned r, unsigned g, unsigned b, unsigned a) {
  const auto add = [](std::uint8_t& to, unsigned value) { to = std::uint8_t(to + value > 255 ? 255 : to + value); };
  add(destination[2], r); add(destination[1], g); add(destination[0], b); add(destination[3], a);
}
// 'destination-out' over a row, by each source pixel's alpha byte: the same bytes as
// compositeCanvasPixel, which rounds d * (255 - a) / 255 (never a tie, 255 being odd).
inline void cutCanvasRow(std::uint8_t* destination, const std::uint8_t* alphas, std::size_t count) {
  for (std::size_t i = 0; i < count; ++i) for (unsigned c = 0; c < 4; ++c) {
    const unsigned value = destination[i * 4 + c] * (255U - alphas[i]) + 128;
    destination[i * 4 + c] = static_cast<std::uint8_t>((value + (value >> 8)) >> 8);
  }
}
}  // namespace pmjs
