import assert from "node:assert/strict";
import test from "node:test";
import {
  AsciiBufferPool,
  buildToneLUT,
  computeCropRect,
  computeGridDimensions,
  convertPixelsToAscii,
  frameToPlainText,
} from "../asciiCore";
import { DEFAULT_SETTINGS, resolveRamp } from "../presets";

test("buildToneLUT handles neutral, invert, brightness, and gamma correctly", () => {
  const neutral = buildToneLUT(0, 0, 1.0, false);
  assert.equal(neutral[0], 0);
  assert.equal(neutral[255], 255);
  assert.ok(neutral[128]! >= 127 && neutral[128]! <= 129);

  const inverted = buildToneLUT(0, 0, 1.0, true);
  assert.equal(inverted[0], 255);
  assert.equal(inverted[255], 0);

  const brighter = buildToneLUT(50, 0, 1.0, false);
  assert.ok(brighter[100]! > neutral[100]!);

  const liftedGamma = buildToneLUT(0, 0, 2.0, false);
  assert.ok(liftedGamma[64]! > neutral[64]!);
});

test("computeCropRect zooms and pans within bounds", () => {
  const full = computeCropRect(1920, 1080, 1.0, 0, 0, "fit");
  assert.equal(full.sx, 0);
  assert.equal(full.sy, 0);
  assert.equal(full.sw, 1920);
  assert.equal(full.sh, 1080);

  const zoomedCenter = computeCropRect(1000, 500, 2.0, 0, 0, "fit");
  assert.equal(zoomedCenter.sw, 500);
  assert.equal(zoomedCenter.sh, 250);
  assert.equal(zoomedCenter.sx, 250);
  assert.equal(zoomedCenter.sy, 125);

  const zoomedMaxRight = computeCropRect(1000, 500, 2.0, 1, 1, "fit");
  assert.equal(zoomedMaxRight.sx, 500);
  assert.equal(zoomedMaxRight.sy, 250);
});

test("computeGridDimensions respects character aspect ratio and quality limits", () => {
  // 16:9 image at 160 cols with charAspect=0.6 should yield ~54 rows
  const dims = computeGridDimensions(
    1600,
    900,
    { ...DEFAULT_SETTINGS, cols: 160, autoHeight: true, density: 1.0 },
    0.6,
    "balanced",
    1.0
  );
  assert.equal(dims.cols, 160);
  assert.equal(dims.rows, 54);

  // Performance cap should clamp cols <= 160
  const capped = computeGridDimensions(
    1000,
    1000,
    { ...DEFAULT_SETTINGS, cols: 300, autoHeight: true, density: 1.0 },
    0.6,
    "performance",
    1.0
  );
  assert.ok(capped.cols <= 160);
  // Performance cap on a tall 9:16 portrait video should scale cols down proportionally
  // to preserve exact aspect ratio instead of squishing vertically.
  const portrait = computeGridDimensions(
    1080,
    1920,
    { ...DEFAULT_SETTINGS, cols: 160, autoHeight: true, density: 1.0 },
    0.6,
    "performance",
    1.0
  );
  assert.ok(portrait.rows <= 100);
  const renderedRatio = portrait.cols / (portrait.rows / 0.6);
  const sourceRatio = 1080 / 1920;
  assert.ok(
    Math.abs(renderedRatio - sourceRatio) < 0.02,
    `Expected ratio ~${sourceRatio.toFixed(3)}, got ${renderedRatio.toFixed(3)}`
  );
});

test("convertPixelsToAscii maps dark and bright pixels using BT.709 perceptual luminance", () => {
  // 3x1 pixels: black, pure green, white
  const rgba = new Uint8ClampedArray([
    0, 0, 0, 255,
    0, 255, 0, 255, // BT.709 luma = 0.7152 * 255 ~= 182
    255, 255, 255, 255,
  ]);
  const settings = {
    ...DEFAULT_SETTINGS,
    characterPreset: "standard" as const,
    brightness: 0,
    contrast: 0,
    gamma: 1.0,
    sharpness: 0,
    invert: false,
    colorMode: "monochrome" as const,
  };
  const frame = convertPixelsToAscii(rgba, 3, 1, settings);
  const ramp = resolveRamp(settings);
  assert.equal(frame.charIndices[0], 0); // black -> space
  assert.equal(frame.charIndices[2], ramp.length - 1); // white -> @
  assert.ok(frame.charIndices[1]! > 0 && frame.charIndices[1]! < ramp.length - 1);

  const txt = frameToPlainText(frame);
  assert.equal(txt.length, 3);
  assert.equal(txt[0], " ");
  assert.equal(txt[2], "@");
});

test("convertPixelsToAscii produces exact line breaks and preserves color channels", () => {
  // 2x2 grid: red, green, blue, white
  const rgba = new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 255,
    0, 0, 255, 255,
    255, 255, 255, 255,
  ]);
  const pool = new AsciiBufferPool();
  const settings = {
    ...DEFAULT_SETTINGS,
    colorMode: "color" as const,
    saturation: 100,
    brightness: 0,
    contrast: 0,
    gamma: 1.0,
    sharpness: 0,
  };
  const frame = convertPixelsToAscii(rgba, 2, 2, settings, pool);
  const txt = frameToPlainText(frame);
  const lines = txt.split("\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[0]!.length, 2);
  assert.equal(lines[1]!.length, 2);

  // Red pixel retains dominant red channel
  assert.ok(frame.colorRGB[0]! > frame.colorRGB[1]!);
  assert.ok(frame.colorRGB[0]! > frame.colorRGB[2]!);

  pool.dispose();
});

test("sharpness filter executes safely without NaN or out-of-bounds", () => {
  const cols = 8;
  const rows = 8;
  const rgba = new Uint8ClampedArray(cols * rows * 4);
  for (let i = 0; i < cols * rows; i++) {
    const v = (i % 2 === 0 ? 40 : 210);
    rgba[i * 4] = v;
    rgba[i * 4 + 1] = v;
    rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }
  const frame = convertPixelsToAscii(rgba, cols, rows, {
    ...DEFAULT_SETTINGS,
    sharpness: 80,
  });
  assert.equal(frame.charIndices.length, cols * rows);
  for (let i = 0; i < frame.luminance.length; i++) {
    assert.ok(frame.luminance[i]! >= 0 && frame.luminance[i]! <= 255);
  }
});
