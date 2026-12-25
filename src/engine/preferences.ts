import { DEFAULT_SETTINGS } from "./presets";
import type { AsciiSettings, QualityMode, RendererBackend, UserPreferences } from "./types";

const PREFS_KEY = "glyph-ascii-studio-prefs-v2";

export const DEFAULT_PREFERENCES: UserPreferences = {
  qualityMode: "balanced",
  rendererBackend: "auto",
  showPerfOverlay: true,
  lastSettings: DEFAULT_SETTINGS,
};

function isFiniteNum(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}

function isHexColor(v: unknown): v is string {
  return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
}

function sanitizeSettings(raw: unknown): AsciiSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_SETTINGS };
  const s = raw as Partial<AsciiSettings>;
  const validPresetIds = new Set([
    "standard",
    "dense",
    "minimal",
    "binary",
    "numeric",
    "matrix",
    "blocks",
    "custom",
  ]);
  const validColorModes = new Set(["monochrome", "grayscale", "color"]);
  const validCropModes = new Set(["fit", "fill", "free"]);

  return {
    characterPreset:
      typeof s.characterPreset === "string" && validPresetIds.has(s.characterPreset)
        ? s.characterPreset
        : DEFAULT_SETTINGS.characterPreset,
    customRamp:
      typeof s.customRamp === "string" && s.customRamp.length <= 200
        ? s.customRamp
        : DEFAULT_SETTINGS.customRamp,
    cols: isFiniteNum(s.cols, 16, 360) ? Math.round(s.cols) : DEFAULT_SETTINGS.cols,
    autoHeight: typeof s.autoHeight === "boolean" ? s.autoHeight : DEFAULT_SETTINGS.autoHeight,
    rows: isFiniteNum(s.rows, 8, 220) ? Math.round(s.rows) : DEFAULT_SETTINGS.rows,
    density: isFiniteNum(s.density, 0.5, 1.5) ? s.density : DEFAULT_SETTINGS.density,
    fontSizeScale: isFiniteNum(s.fontSizeScale, 0.75, 1.35)
      ? s.fontSizeScale
      : DEFAULT_SETTINGS.fontSizeScale,

    brightness: isFiniteNum(s.brightness, -100, 100) ? s.brightness : DEFAULT_SETTINGS.brightness,
    contrast: isFiniteNum(s.contrast, -100, 100) ? s.contrast : DEFAULT_SETTINGS.contrast,
    gamma: isFiniteNum(s.gamma, 0.3, 2.8) ? s.gamma : DEFAULT_SETTINGS.gamma,
    sharpness: isFiniteNum(s.sharpness, 0, 100) ? s.sharpness : DEFAULT_SETTINGS.sharpness,
    invert: typeof s.invert === "boolean" ? s.invert : DEFAULT_SETTINGS.invert,

    zoom: isFiniteNum(s.zoom, 1, 4) ? s.zoom : DEFAULT_SETTINGS.zoom,
    panX: isFiniteNum(s.panX, -1, 1) ? s.panX : DEFAULT_SETTINGS.panX,
    panY: isFiniteNum(s.panY, -1, 1) ? s.panY : DEFAULT_SETTINGS.panY,
    cropMode:
      typeof s.cropMode === "string" && validCropModes.has(s.cropMode)
        ? s.cropMode
        : DEFAULT_SETTINGS.cropMode,
    aspectLock: typeof s.aspectLock === "boolean" ? s.aspectLock : DEFAULT_SETTINGS.aspectLock,

    colorMode:
      typeof s.colorMode === "string" && validColorModes.has(s.colorMode)
        ? s.colorMode
        : DEFAULT_SETTINGS.colorMode,
    foregroundColor: isHexColor(s.foregroundColor)
      ? s.foregroundColor
      : DEFAULT_SETTINGS.foregroundColor,
    backgroundColor: isHexColor(s.backgroundColor)
      ? s.backgroundColor
      : DEFAULT_SETTINGS.backgroundColor,
    saturation: isFiniteNum(s.saturation, 0, 200) ? s.saturation : DEFAULT_SETTINGS.saturation,
  };
}

export function loadPreferences(): UserPreferences {
  if (typeof window === "undefined") return { ...DEFAULT_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const validQuality = new Set<QualityMode>(["performance", "balanced", "high"]);
    const validBackend = new Set<RendererBackend>(["auto", "canvas2d", "webgl2"]);

    return {
      qualityMode:
        typeof parsed.qualityMode === "string" && validQuality.has(parsed.qualityMode as QualityMode)
          ? (parsed.qualityMode as QualityMode)
          : DEFAULT_PREFERENCES.qualityMode,
      rendererBackend:
        typeof parsed.rendererBackend === "string" &&
        validBackend.has(parsed.rendererBackend as RendererBackend)
          ? (parsed.rendererBackend as RendererBackend)
          : DEFAULT_PREFERENCES.rendererBackend,
      showPerfOverlay:
        typeof parsed.showPerfOverlay === "boolean"
          ? parsed.showPerfOverlay
          : DEFAULT_PREFERENCES.showPerfOverlay,
      lastSettings: sanitizeSettings(parsed.lastSettings),
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: UserPreferences): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or privacy-mode errors gracefully
  }
}

export function clearPreferences(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PREFS_KEY);
  } catch {
    // Ignore
  }
}
