import { DEFAULT_CHAR_ASPECT, MONOSPACE_FONT_STACK } from "./asciiCore";
import type { AsciiFrameData } from "./types";

let cachedCharAspect: number | null = null;

/**
 * Measures the exact monospace character advance width / cell height ratio
 * for our active rendering font on the current device.
 */
export function measureCharAspect(force = false): number {
  if (typeof document === "undefined") return DEFAULT_CHAR_ASPECT;
  if (cachedCharAspect !== null && !force) return cachedCharAspect;

  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return DEFAULT_CHAR_ASPECT;

    const fontSize = 20;
    const lineHeightFactor = 1.0;
    ctx.font = `${fontSize}px ${MONOSPACE_FONT_STACK}`;
    const sample = "MMMMMMMMMM0000000000";
    const metrics = ctx.measureText(sample);
    const avgWidth = metrics.width / sample.length;
    const cellHeight = fontSize * lineHeightFactor;

    if (avgWidth > 0 && cellHeight > 0) {
      cachedCharAspect = avgWidth / cellHeight;
      return cachedCharAspect;
    }
  } catch {
    // Fallback
  }
  return DEFAULT_CHAR_ASPECT;
}

export interface CanvasRenderOptions {
  transparentBackground?: boolean;
  targetWidth?: number;
  targetHeight?: number;
  charAspect?: number;
  devicePixelRatio?: number;
}

/**
 * High-performance HTML Canvas 2D ASCII frame renderer.
 * Uses row batching for monochrome mode and quantized fillStyle grouping for grayscale/color
 * to minimize Canvas state switches while maintaining razor-sharp typography.
 */
export function renderAsciiToCanvas2D(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  frame: AsciiFrameData,
  options: CanvasRenderOptions = {}
): { renderMs: number; width: number; height: number } {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const { cols, rows, ramp, charIndices, colorRGB, colorMode, foregroundColor, backgroundColor } =
    frame;

  const charAspect = options.charAspect ?? measureCharAspect();
  const dpr = options.devicePixelRatio ?? 1;

  // Determine exact cell size and canvas dimensions
  let cssWidth = options.targetWidth ?? canvas.width;
  let cssHeight = options.targetHeight ?? canvas.height;

  if (!options.targetWidth || !options.targetHeight) {
    const baseW = options.targetWidth ?? Math.max(640, cols * 8);
    cssWidth = baseW;
    const cellW = baseW / cols;
    const cellH = cellW / charAspect;
    cssHeight = Math.max(1, Math.round(cellH * rows));
  }

  const pixelW = Math.max(1, Math.round(cssWidth * dpr));
  const pixelH = Math.max(1, Math.round(cssHeight * dpr));

  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }

  const ctx = canvas.getContext("2d", {
    alpha: Boolean(options.transparentBackground),
  }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;

  if (!ctx) {
    return { renderMs: 0, width: pixelW, height: pixelH };
  }

  // Clear or paint background
  if (options.transparentBackground) {
    ctx.clearRect(0, 0, pixelW, pixelH);
  } else {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, pixelW, pixelH);
  }

  const cellW = pixelW / cols;
  const cellH = pixelH / rows;
  const fontSize = Math.max(2, cellH * frame.fontSizeScale);

  ctx.font = `${fontSize.toFixed(2)}px ${MONOSPACE_FONT_STACK}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  const rampChars = Array.from(ramp);
  const maxRampIdx = Math.max(0, rampChars.length - 1);

  if (colorMode === "monochrome") {
    // Fast path: single fillStyle and draw per row using textAlign=left at exact stride
    // Wait: proportional fallbacks for unicode blocks/katakana could drift in single-string fillText.
    // Use per-cell placement only for non-ASCII glyphs; fast row string for pure ASCII ramps.
    ctx.fillStyle = foregroundColor;
    const isPureAscii = rampChars.every((ch) => ch.charCodeAt(0) < 128);

    if (isPureAscii) {
      ctx.textAlign = "left";
      // Check if canvas font advance matches cellW within tight tolerance
      const measureW = ctx.measureText("M").width;
      const useFastRow = Math.abs(measureW - cellW) <= Math.max(0.18, cellW * 0.04);

      if (useFastRow) {
        for (let y = 0; y < rows; y++) {
          const rowOff = y * cols;
          let line = "";
          for (let x = 0; x < cols; x++) {
            const idx = charIndices[rowOff + x] ?? 0;
            line += rampChars[idx > maxRampIdx ? maxRampIdx : idx] ?? " ";
          }
          ctx.fillText(line, 0, (y + 0.5) * cellH);
        }
      } else {
        ctx.textAlign = "center";
        for (let y = 0; y < rows; y++) {
          const rowOff = y * cols;
          const cy = (y + 0.5) * cellH;
          for (let x = 0; x < cols; x++) {
            const idx = charIndices[rowOff + x] ?? 0;
            const ch = rampChars[idx > maxRampIdx ? maxRampIdx : idx] ?? " ";
            if (ch === " ") continue;
            ctx.fillText(ch, (x + 0.5) * cellW, cy);
          }
        }
      }
    } else {
      ctx.textAlign = "center";
      for (let y = 0; y < rows; y++) {
        const rowOff = y * cols;
        const cy = (y + 0.5) * cellH;
        for (let x = 0; x < cols; x++) {
          const idx = charIndices[rowOff + x] ?? 0;
          const ch = rampChars[idx > maxRampIdx ? maxRampIdx : idx] ?? " ";
          if (ch === " ") continue;
          ctx.fillText(ch, (x + 0.5) * cellW, cy);
        }
      }
    }
  } else if (colorMode === "grayscale") {
    // Quantize to 64 levels to drastically minimize ctx.fillStyle changes
    const buckets: Array<number[]> = Array.from({ length: 64 }, () => []);
    for (let i = 0; i < cols * rows; i++) {
      const idx = charIndices[i] ?? 0;
      const ch = rampChars[idx > maxRampIdx ? maxRampIdx : idx] ?? " ";
      if (ch === " ") continue;
      const v = colorRGB[i * 3] ?? 0;
      const bucket = Math.min(63, v >> 2);
      buckets[bucket]!.push(i);
    }

    for (let b = 0; b < 64; b++) {
      const cells = buckets[b]!;
      if (cells.length === 0) continue;
      const shade = Math.min(255, Math.round((b / 63) * 255));
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      for (let k = 0; k < cells.length; k++) {
        const i = cells[k]!;
        const y = Math.floor(i / cols);
        const x = i - y * cols;
        const idx = charIndices[i] ?? 0;
        const ch = rampChars[idx > maxRampIdx ? maxRampIdx : idx] ?? " ";
        ctx.fillText(ch, (x + 0.5) * cellW, (y + 0.5) * cellH);
      }
    }
  } else {
    // Full color mode: group cells by quantized 5-bit RGB (32x32x32) to cut fillStyle churn dramatically
    let lastColor = "";
    for (let y = 0; y < rows; y++) {
      const rowOff = y * cols;
      const cy = (y + 0.5) * cellH;
      for (let x = 0; x < cols; x++) {
        const i = rowOff + x;
        const idx = charIndices[i] ?? 0;
        const ch = rampChars[idx > maxRampIdx ? maxRampIdx : idx] ?? " ";
        if (ch === " ") continue;
        const c = i * 3;
        // Mild quantization (step 4) is visually indistinguishable on text glyphs and saves switches
        const r = colorRGB[c]! & 0xfc;
        const g = colorRGB[c + 1]! & 0xfc;
        const b = colorRGB[c + 2]! & 0xfc;
        const colorStr = `rgb(${r},${g},${b})`;
        if (colorStr !== lastColor) {
          ctx.fillStyle = colorStr;
          lastColor = colorStr;
        }
        ctx.fillText(ch, (x + 0.5) * cellW, cy);
      }
    }
  }

  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  return { renderMs: t1 - t0, width: pixelW, height: pixelH };
}

/**
 * Helper: parse #rrggbb hex string into normalized 0..1 RGB tuple.
 */
export function hexToRgbNormalized(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [1, 1, 1];
  const n = Number.parseInt(clean, 16);
  if (Number.isNaN(n)) return [1, 1, 1];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
