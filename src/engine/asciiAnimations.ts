import type { AsciiFrameData } from "./types";

export type AnimationId =
  | "none"
  | "radial-ripple"
  | "self-arranging"
  | "typewriter"
  | "column-rain"
  | "diagonal-shimmer"
  | "cipher-decode"
  | "spiral-converge"
  | "aperture-scan"
  | "living-breathe"
  | "gravity-settle"
  | "luminance-bloom"
  | "fluid-turbulence";

export interface AnimationOption {
  id: AnimationId;
  label: string;
  description: string;
}

export const ANIMATION_OPTIONS: AnimationOption[] = [
  { id: "none", label: "None", description: "No animation" },
  { id: "radial-ripple", label: "Radial Ripple", description: "Concentric wave from center" },
  { id: "self-arranging", label: "Self-Arranging", description: "Scattered glyphs glide into place" },
  { id: "typewriter", label: "Typewriter Reveal", description: "Sequential left-to-right typing" },
  { id: "column-rain", label: "Column Rain Reveal", description: "Staggered vertical drops" },
  { id: "diagonal-shimmer", label: "Diagonal Shimmer", description: "Sweeping shimmer wave" },
  { id: "cipher-decode", label: "Cipher Decode", description: "Glyphs decrypt into the image" },
  { id: "spiral-converge", label: "Spiral Converge", description: "Outer spiral locks inward" },
  { id: "aperture-scan", label: "Aperture Scan Sweep", description: "Crisp horizontal scanner bar" },
  { id: "living-breathe", label: "Living Breathe", description: "Harmonic luminance pulse" },
  { id: "gravity-settle", label: "Gravity Settle", description: "Glyphs fall and bounce into rows" },
  { id: "luminance-bloom", label: "Luminance Bloom", description: "Highlights emerge before shadows" },
  { id: "fluid-turbulence", label: "Fluid Turbulence", description: "Organic swirl settles smoothly" },
];

export interface AnimationSettings {
  intro: AnimationId;
  outro: AnimationId;
  introDuration: number; // seconds
  outroDuration: number; // seconds
  holdDuration: number; // seconds (used when animating still images)
}

export const DEFAULT_ANIMATION_SETTINGS: AnimationSettings = {
  intro: "self-arranging",
  outro: "self-arranging",
  introDuration: 1.8,
  outroDuration: 1.5,
  holdDuration: 1.6,
};

export function hasActiveAnimation(anim: AnimationSettings): boolean {
  return anim.intro !== "none" || anim.outro !== "none";
}

/**
 * Applies Intro/Outro animations directly inside a video's natural [0, totalDuration] timeline
 * so the video duration never increases and audio stays perfectly in sync.
 */
export function applyTimelineAnimation(
  base: AsciiFrameData,
  anim: AnimationSettings | undefined,
  relTime: number,
  totalDuration: number
): AsciiFrameData {
  if (!anim || !hasActiveAnimation(anim) || totalDuration <= 0.1) {
    return base;
  }

  const t = Math.max(0, Math.min(totalDuration, relTime));

  // Clamp intro/outro cleanly so they never overlap past half the clip on very short videos
  const maxHalf = totalDuration * 0.5;
  const introDur = anim.intro !== "none" ? Math.min(anim.introDuration, maxHalf) : 0;
  const outroDur = anim.outro !== "none" ? Math.min(anim.outroDuration, maxHalf) : 0;

  if (introDur > 0.02 && t < introDur) {
    const progress = clamp01(t / introDur);
    return applyAsciiAnimation(base, anim.intro, progress, t);
  }

  if (outroDur > 0.02 && t > totalDuration - outroDur) {
    const progress = clamp01((totalDuration - t) / outroDur);
    return applyAsciiAnimation(base, anim.outro, progress, t);
  }

  return base;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - clamp01(t), 3);
}

// Fast deterministic integer hash returning [0, 1)
function hash2d(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  h = h ^ (h >> 16);
  return (h >>> 0) / 4294967296;
}

/**
 * Applies one of the 12 deterministic ASCII animations to a base frame.
 * @param base Frame at rest (progress = 1)
 * @param animationId Chosen effect
 * @param progress Normalized [0, 1]: 0 = dispersed/unrevealed, 1 = settled crisp image.
 *                 Intro sweeps 0 -> 1; Outro sweeps 1 -> 0.
 * @param phase Continuous clock in seconds for smooth shimmer/cipher/breathe modulation.
 */
export function applyAsciiAnimation(
  base: AsciiFrameData,
  animationId: AnimationId,
  progress: number,
  phase = 0
): AsciiFrameData {
  if (animationId === "none" || progress >= 0.999) {
    return base;
  }

  const p = clamp01(progress);
  const { cols, rows, ramp } = base;
  const total = cols * rows;
  const rampChars = Array.from(ramp);
  const maxRamp = Math.max(1, rampChars.length - 1);

  const charIndices = new Uint16Array(total);
  const colorRGB = new Uint8ClampedArray(total * 3);
  const luminance = new Uint8Array(total);

  const cx = (cols - 1) * 0.5;
  const cy = (rows - 1) * 0.5;
  const maxDist = Math.hypot(cx, cy) || 1;
  const eased = easeOutCubic(p);
  const invEased = 1 - eased;

  const setCell = (dst: number, src: number, intensity = 1, charOverride = -1) => {
    if (src < 0 || src >= total || intensity <= 0.001) {
      charIndices[dst] = 0;
      luminance[dst] = 0;
      const dc = dst * 3;
      colorRGB[dc] = 0;
      colorRGB[dc + 1] = 0;
      colorRGB[dc + 2] = 0;
      return;
    }
    const baseIdx = base.charIndices[src] ?? 0;
    const finalIdx =
      charOverride >= 0
        ? Math.min(maxRamp, Math.max(0, Math.round(charOverride)))
        : Math.min(maxRamp, Math.max(0, Math.round(baseIdx * Math.min(1, intensity))));
    charIndices[dst] = finalIdx;
    luminance[dst] = Math.min(255, Math.round((base.luminance[src] ?? 0) * intensity));

    const sc = src * 3;
    const dc = dst * 3;
    const scale = Math.min(1.4, intensity);
    colorRGB[dc] = Math.min(255, Math.round((base.colorRGB[sc] ?? 0) * scale));
    colorRGB[dc + 1] = Math.min(255, Math.round((base.colorRGB[sc + 1] ?? 0) * scale));
    colorRGB[dc + 2] = Math.min(255, Math.round((base.colorRGB[sc + 2] ?? 0) * scale));
  };

  switch (animationId) {
    case "radial-ripple": {
      const waveRadius = eased * 1.25;
      const band = 0.14;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          const dist = Math.hypot(x - cx, (y - cy) * 1.2) / maxDist;
          if (dist < waveRadius - band) {
            setCell(i, i, 1);
          } else if (dist < waveRadius) {
            const w = (waveRadius - dist) / band;
            const ripple = 0.5 + 0.5 * Math.sin((dist - waveRadius) * 28 + phase * 10);
            const idx = Math.round((base.charIndices[i] ?? 0) * w + maxRamp * ripple * (1 - w) * 0.65);
            setCell(i, i, 0.55 + 0.8 * (1 - w), idx);
          }
        }
      }
      break;
    }

    case "self-arranging": {
      // Scatter destination glyphs deterministically and pull them into exact cells
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const src = y * cols + x;
          const delay = hash2d(x, y, 7) * 0.35;
          const local = easeOutCubic((p - delay) / Math.max(0.01, 1 - delay));
          if (local <= 0.01) continue;
          const ox = (hash2d(x, y, 13) - 0.5) * cols * 0.75 * (1 - local);
          const oy = (hash2d(x, y, 29) - 0.5) * rows * 0.85 * (1 - local);
          const dx = Math.round(x + ox);
          const dy = Math.round(y + oy);
          if (dx >= 0 && dx < cols && dy >= 0 && dy < rows) {
            setCell(dy * cols + dx, src, 0.35 + 0.65 * local);
          }
        }
      }
      break;
    }

    case "typewriter": {
      const revealCount = Math.floor(p * total);
      const cursorBand = Math.max(1, Math.min(8, Math.floor(cols * 0.04)));
      for (let i = 0; i < total; i++) {
        if (i < revealCount) {
          setCell(i, i, 1);
        } else if (i < revealCount + cursorBand) {
          setCell(i, i, 1.35, maxRamp);
        }
      }
      break;
    }

    case "column-rain": {
      for (let x = 0; x < cols; x++) {
        const colDelay = hash2d(x, 0, 17) * 0.42;
        const speed = 1.0 + hash2d(x, 1, 31) * 0.45;
        const head = ((p - colDelay) / Math.max(0.01, 1 - colDelay)) * speed * (rows + 8);
        for (let y = 0; y < rows; y++) {
          const i = y * cols + x;
          if (y < head - 4) {
            setCell(i, i, 1);
          } else if (y < head) {
            const k = (head - y) / 4;
            const rainIdx = Math.round(hash2d(x, Math.floor(y + phase * 18), 41) * maxRamp);
            setCell(i, i, 0.7 + 0.65 * (1 - k), rainIdx);
          }
        }
      }
      break;
    }

    case "diagonal-shimmer": {
      const span = cols + rows;
      const front = eased * (span + 18) - 6;
      const width = Math.max(6, span * 0.08);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          const d = x + y;
          if (d < front - width) {
            setCell(i, i, 1);
          } else if (d < front) {
            const t = (front - d) / width;
            const shimmer = hash2d(x + Math.floor(phase * 22), y, 53);
            setCell(i, i, 0.75 + 0.65 * (1 - t), shimmer * maxRamp);
          }
        }
      }
      break;
    }

    case "cipher-decode": {
      const stepPhase = Math.floor(phase * 16);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          const lockAt = hash2d(x, y, 71) * 0.88;
          if (p >= lockAt) {
            setCell(i, i, 1);
          } else if (p > lockAt - 0.35) {
            const rnd = hash2d(x, y, stepPhase + 97);
            const glyphIdx = Math.max(1, Math.round(rnd * maxRamp));
            setCell(i, i, 0.85, glyphIdx);
          } else if ((base.luminance[i] ?? 0) > 40) {
            const rnd = hash2d(x, y, stepPhase + 19);
            setCell(i, i, 0.35, Math.round(rnd * maxRamp * 0.6));
          }
        }
      }
      break;
    }

    case "spiral-converge": {
      const totalAngle = Math.PI * 2 * 4.5;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          const dx = x - cx;
          const dy = (y - cy) * 1.15;
          const rNorm = Math.hypot(dx, dy) / maxDist; // 1 = edge, 0 = center
          const angle = Math.atan2(dy, dx) + Math.PI; // 0..2pi
          // Outer cells reveal first, converging inward to center
          const order = 1 - rNorm + (angle / totalAngle) * 0.25;
          const normalized = clamp01(order / 1.15);
          if (p >= normalized) {
            const settle = clamp01((p - normalized) * 6);
            setCell(i, i, 0.45 + 0.55 * settle);
          }
        }
      }
      break;
    }

    case "aperture-scan": {
      const scanY = eased * (rows + 2);
      const band = Math.max(2, rows * 0.06);
      for (let y = 0; y < rows; y++) {
        const dist = scanY - y;
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          if (dist > band) {
            setCell(i, i, 1);
          } else if (dist > 0) {
            const boost = 1 + 0.45 * (1 - dist / band);
            setCell(i, i, boost, dist < 1.2 ? maxRamp : -1);
          }
        }
      }
      break;
    }

    case "living-breathe": {
      const breath = 0.5 + 0.5 * Math.sin(phase * 4.2);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          const r = Math.hypot(x - cx, y - cy) / maxDist;
          const wave = Math.sin(r * 10 - phase * 6) * 0.5 + 0.5;
          const gain = eased * (0.72 + 0.28 * wave) + invEased * breath * 0.22;
          setCell(i, i, Math.max(0, gain));
        }
      }
      break;
    }

    case "gravity-settle": {
      for (let y = 0; y < rows; y++) {
        const rowDelay = ((rows - 1 - y) / Math.max(1, rows)) * 0.45;
        for (let x = 0; x < cols; x++) {
          const src = y * cols + x;
          if ((base.charIndices[src] ?? 0) === 0) continue;
          const colJitter = hash2d(x, y, 61) * 0.14;
          const t = clamp01((p - rowDelay - colJitter) / Math.max(0.01, 1 - rowDelay - colJitter));
          if (t <= 0) continue;
          // Parabolic fall with subtle damped settle bounce
          const bounce = t < 0.78 ? (t / 0.78) ** 2 : 1 - Math.sin(((t - 0.78) / 0.22) * Math.PI) * 0.08;
          const dropFrom = -rows * 0.15;
          const curY = Math.round(dropFrom + (y - dropFrom) * bounce);
          if (curY >= 0 && curY < rows) {
            setCell(curY * cols + x, src, 0.35 + 0.65 * Math.min(1, t * 1.4));
          }
        }
      }
      break;
    }

    case "luminance-bloom": {
      for (let i = 0; i < total; i++) {
        const lumaNorm = (base.luminance[i] ?? 0) / 255; // 1 = bright, 0 = dark
        const revealAt = (1 - lumaNorm) * 0.72;
        if (p >= revealAt) {
          const local = easeOutCubic((p - revealAt) / Math.max(0.08, 1 - revealAt));
          setCell(i, i, 0.25 + 0.75 * local);
        }
      }
      break;
    }

    case "fluid-turbulence": {
      const amp = invEased * Math.max(4, Math.min(cols, rows) * 0.26);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const dst = y * cols + x;
          const nx = x / Math.max(1, cols);
          const ny = y / Math.max(1, rows);
          const ox = Math.sin(ny * 8.5 + phase * 3.2) * amp + Math.cos(nx * 6.0 - phase * 2.4) * amp * 0.5;
          const oy = Math.cos(nx * 8.2 + phase * 2.9) * amp * 0.7 + Math.sin(ny * 5.8 - phase * 2.1) * amp * 0.4;
          const sx = Math.min(cols - 1, Math.max(0, Math.round(x + ox)));
          const sy = Math.min(rows - 1, Math.max(0, Math.round(y + oy)));
          setCell(dst, sy * cols + sx, 0.2 + 0.8 * eased);
        }
      }
      break;
    }
  }

  return {
    ...base,
    charIndices,
    colorRGB,
    luminance,
  };
}
