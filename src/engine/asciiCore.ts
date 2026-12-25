import { resolveRamp } from "./presets";
import type { AsciiFrameData, AsciiSettings, CropRect, QualityMode } from "./types";

export const MONOSPACE_FONT_STACK =
  '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';

export const DEFAULT_CHAR_ASPECT = 0.6; // width / height

export const QUALITY_MAX_COLS: Record<QualityMode, number> = {
  performance: 160,
  balanced: 220,
  high: 360,
};

export const QUALITY_MAX_ROWS: Record<QualityMode, number> = {
  performance: 100,
  balanced: 150,
  high: 220,
};

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Computes source crop rectangle given natural media size and framing controls.
 */
export function computeCropRect(
  srcW: number,
  srcH: number,
  zoom: number,
  panX: number,
  panY: number,
  cropMode: AsciiSettings["cropMode"],
  targetAspect?: number
): CropRect {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  let baseW = safeW;
  let baseH = safeH;

  if (cropMode === "fill" && targetAspect && targetAspect > 0) {
    const srcAspect = safeW / safeH;
    if (srcAspect > targetAspect) {
      baseW = safeH * targetAspect;
      baseH = safeH;
    } else {
      baseW = safeW;
      baseH = safeW / targetAspect;
    }
  }

  const safeZoom = clamp(zoom, 1, 4);
  const sw = Math.max(1, baseW / safeZoom);
  const sh = Math.max(1, baseH / safeZoom);

  const maxOffsetX = Math.max(0, safeW - sw);
  const maxOffsetY = Math.max(0, safeH - sh);

  // panX/panY in [-1, 1], 0 is centered
  const sx = clamp((maxOffsetX * (panX + 1)) / 2, 0, Math.max(0, safeW - sw));
  const sy = clamp((maxOffsetY * (panY + 1)) / 2, 0, Math.max(0, safeH - sh));

  return { sx, sy, sw, sh };
}

/**
 * Computes exact output ASCII grid dimensions honoring character cell aspect ratio
 * and quality caps.
 */
export function computeGridDimensions(
  cropW: number,
  cropH: number,
  settings: AsciiSettings,
  charAspect: number,
  qualityMode: QualityMode,
  adaptiveScale = 1.0
): { cols: number; rows: number } {
  const maxCols = QUALITY_MAX_COLS[qualityMode];
  const maxRows = QUALITY_MAX_ROWS[qualityMode];
  const safeAspect = clamp(charAspect, 0.35, 1.1);
  const scale = clamp(adaptiveScale, 0.35, 1.0);
  const densityFactor = clamp(settings.density, 0.5, 1.5);

  const requestedCols = Math.round(settings.cols * densityFactor * scale);
  let cols = clamp(requestedCols, 16, maxCols);

  let rows: number;
  if (settings.autoHeight || settings.aspectLock) {
    const srcRatio = Math.max(1, cropH) / Math.max(1, cropW);
    rows = Math.round(cols * srcRatio * safeAspect);

    // If height hits the quality cap, scale cols down proportionally so aspect ratio NEVER stretches/squishes
    if (rows > maxRows) {
      rows = maxRows;
      cols = clamp(Math.round(rows / (srcRatio * safeAspect)), 16, maxCols);
    } else if (rows < 8) {
      rows = 8;
      cols = clamp(Math.round(rows / (srcRatio * safeAspect)), 16, maxCols);
    }
  } else {
    rows = clamp(Math.round(settings.rows * densityFactor * scale), 8, maxRows);
  }

  return { cols, rows };
}

/**
 * Builds a 256-entry luminance tone curve LUT incorporating brightness, contrast, gamma, and inversion.
 */
export function buildToneLUT(
  brightness: number,
  contrast: number,
  gamma: number,
  invert: boolean
): Uint8Array {
  const lut = new Uint8Array(256);
  const brightShift = clamp(brightness, -100, 100) / 200; // -0.5..0.5
  const c = clamp(contrast, -100, 100) * 1.9;
  const contrastFactor = (259 * (c + 255)) / (255 * Math.max(1, 259 - c));
  const safeGamma = clamp(gamma, 0.3, 2.8);
  const invGamma = 1 / safeGamma;

  for (let i = 0; i < 256; i++) {
    let v = i / 255;
    // Apply contrast around mid-gray 0.5
    v = (v - 0.5) * contrastFactor + 0.5;
    // Apply brightness shift
    v += brightShift;
    v = clamp(v, 0, 1);
    // Apply gamma
    v = Math.pow(v, invGamma);
    if (invert) {
      v = 1 - v;
    }
    lut[i] = Math.round(clamp(v, 0, 1) * 255);
  }
  return lut;
}

/**
 * Reusable buffer pool to prevent GC thrashing during real-time video playback.
 */
export class AsciiBufferPool {
  private cellCount = 0;
  charIndices = new Uint16Array(0);
  colorRGB = new Uint8ClampedArray(0);
  luminance = new Uint8Array(0);
  sharpScratch = new Uint8ClampedArray(0);

  ensure(cols: number, rows: number): void {
    const needed = cols * rows;
    if (needed <= this.cellCount) return;
    this.cellCount = needed;
    this.charIndices = new Uint16Array(needed);
    this.colorRGB = new Uint8ClampedArray(needed * 3);
    this.luminance = new Uint8Array(needed);
    this.sharpScratch = new Uint8ClampedArray(needed * 4);
  }

  dispose(): void {
    this.cellCount = 0;
    this.charIndices = new Uint16Array(0);
    this.colorRGB = new Uint8ClampedArray(0);
    this.luminance = new Uint8Array(0);
    this.sharpScratch = new Uint8ClampedArray(0);
  }
}

/**
 * Fast 3x3 edge-preserving unsharp mask applied on sampled RGBA image data.
 */
function applySharpness(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  cols: number,
  rows: number,
  sharpness: number
): Uint8ClampedArray {
  if (sharpness <= 0 || cols < 3 || rows < 3) return src;
  const amount = clamp(sharpness / 100, 0, 1) * 1.35;

  // Copy borders cleanly
  dst.set(src.subarray(0, cols * rows * 4));

  for (let y = 1; y < rows - 1; y++) {
    const rowOff = y * cols;
    for (let x = 1; x < cols - 1; x++) {
      const idx = (rowOff + x) * 4;
      const up = ((y - 1) * cols + x) * 4;
      const down = ((y + 1) * cols + x) * 4;
      const left = idx - 4;
      const right = idx + 4;

      for (let ch = 0; ch < 3; ch++) {
        const center = src[idx + ch]!;
        const blur = (src[up + ch]! + src[down + ch]! + src[left + ch]! + src[right + ch]!) * 0.25;
        const val = center + amount * (center - blur);
        dst[idx + ch] = val < 0 ? 0 : val > 255 ? 255 : val;
      }
      dst[idx + 3] = src[idx + 3]!;
    }
  }
  return dst;
}

/**
 * Converts raw RGBA pixel data of exact size (cols * rows * 4) into structured ASCII frame data.
 * Pure function — runs identically in main thread, Web Worker, and export pipeline.
 */
export function convertPixelsToAscii(
  rgba: Uint8ClampedArray,
  cols: number,
  rows: number,
  settings: AsciiSettings,
  pool?: AsciiBufferPool
): AsciiFrameData {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const ramp = resolveRamp(settings);
  const rampLen = Math.max(2, ramp.length);
  const maxRampIdx = rampLen - 1;
  const totalCells = cols * rows;

  const lut = buildToneLUT(settings.brightness, settings.contrast, settings.gamma, settings.invert);
  const satScale = clamp(settings.saturation, 0, 200) / 100;
  const isColor = settings.colorMode === "color";
  const isGrayscale = settings.colorMode === "grayscale";
  const doSharp = settings.sharpness > 0;

  let charIndices: Uint16Array;
  let colorRGB: Uint8ClampedArray;
  let luminance: Uint8Array;
  let processedRGBA: Uint8ClampedArray;

  if (pool) {
    pool.ensure(cols, rows);
    charIndices = pool.charIndices.subarray(0, totalCells);
    colorRGB = pool.colorRGB.subarray(0, totalCells * 3);
    luminance = pool.luminance.subarray(0, totalCells);
    processedRGBA = doSharp
      ? applySharpness(rgba, pool.sharpScratch, cols, rows, settings.sharpness)
      : rgba;
  } else {
    charIndices = new Uint16Array(totalCells);
    colorRGB = new Uint8ClampedArray(totalCells * 3);
    luminance = new Uint8Array(totalCells);
    const scratch = doSharp ? new Uint8ClampedArray(totalCells * 4) : rgba;
    processedRGBA = doSharp
      ? applySharpness(rgba, scratch, cols, rows, settings.sharpness)
      : rgba;
  }

  for (let i = 0; i < totalCells; i++) {
    const p = i * 4;
    const r = processedRGBA[p] ?? 0;
    const g = processedRGBA[p + 1] ?? 0;
    const b = processedRGBA[p + 2] ?? 0;
    const a = processedRGBA[p + 3] ?? 255;

    // Premultiply slight transparency against dark neutral so alpha PNGs map sensibly
    const alpha = a / 255;
    // ITU-R BT.709 perceptual luminance
    const rawLuma = (0.2126 * r + 0.7152 * g + 0.0722 * b) * alpha;
    const lumaIdx = rawLuma < 0 ? 0 : rawLuma > 255 ? 255 : Math.round(rawLuma);
    const mappedLuma = lut[lumaIdx] ?? 0;

    luminance[i] = mappedLuma;
    charIndices[i] = Math.round((mappedLuma / 255) * maxRampIdx);

    const cIdx = i * 3;
    if (isColor) {
      // Adjust color gently with brightness/contrast/gamma while keeping hue natural
      const gain = rawLuma > 1 ? mappedLuma / rawLuma : 1;
      const baseR = clamp(r * (settings.invert ? 1 : gain) * alpha, 0, 255);
      const baseG = clamp(g * (settings.invert ? 1 : gain) * alpha, 0, 255);
      const baseB = clamp(b * (settings.invert ? 1 : gain) * alpha, 0, 255);

      if (satScale !== 1) {
        const gray = 0.2126 * baseR + 0.7152 * baseG + 0.0722 * baseB;
        colorRGB[cIdx] = clamp(gray + (baseR - gray) * satScale, 0, 255);
        colorRGB[cIdx + 1] = clamp(gray + (baseG - gray) * satScale, 0, 255);
        colorRGB[cIdx + 2] = clamp(gray + (baseB - gray) * satScale, 0, 255);
      } else {
        colorRGB[cIdx] = baseR;
        colorRGB[cIdx + 1] = baseG;
        colorRGB[cIdx + 2] = baseB;
      }
    } else if (isGrayscale) {
      // Preserve lifted grayscale tone (ensure mid/bright remain legible)
      const v = mappedLuma;
      colorRGB[cIdx] = v;
      colorRGB[cIdx + 1] = v;
      colorRGB[cIdx + 2] = v;
    } else {
      colorRGB[cIdx] = 255;
      colorRGB[cIdx + 1] = 255;
      colorRGB[cIdx + 2] = 255;
    }
  }

  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();

  return {
    cols,
    rows,
    ramp,
    charIndices,
    colorRGB,
    luminance,
    colorMode: settings.colorMode,
    foregroundColor: settings.foregroundColor,
    backgroundColor: settings.backgroundColor,
    fontSizeScale: settings.fontSizeScale,
    processingMs: t1 - t0,
  };
}

/**
 * Generates exact raw ASCII text with proper line breaks and spacing.
 */
export function frameToPlainText(frame: AsciiFrameData): string {
  const { cols, rows, ramp, charIndices } = frame;
  const lines: string[] = new Array(rows);
  const rampChars = Array.from(ramp);
  const maxIdx = Math.max(0, rampChars.length - 1);

  for (let y = 0; y < rows; y++) {
    const rowOff = y * cols;
    let line = "";
    for (let x = 0; x < cols; x++) {
      const idx = charIndices[rowOff + x] ?? 0;
      line += rampChars[idx > maxIdx ? maxIdx : idx] ?? " ";
    }
    lines[y] = line;
  }
  return lines.join("\n");
}
