export type MediaKind = "image" | "video";

export type ViewMode = "ascii" | "original" | "split" | "edit";

export type ColorMode = "monochrome" | "grayscale" | "color";

export type QualityMode = "performance" | "balanced" | "high";

export type RendererBackend = "auto" | "canvas2d" | "webgl2";

export type ActiveRendererBackend = "canvas2d" | "webgl2";

export type CropMode = "fit" | "fill" | "free";

export type CharacterPresetId =
  | "standard"
  | "dense"
  | "minimal"
  | "binary"
  | "numeric"
  | "matrix"
  | "blocks"
  | "custom";

export interface CharacterPreset {
  id: CharacterPresetId;
  label: string;
  ramp: string; // Ordered dark -> light
  description: string;
}

export interface AsciiSettings {
  // Characters
  characterPreset: CharacterPresetId;
  customRamp: string;
  cols: number; // Output width in character columns
  autoHeight: boolean;
  rows: number; // Used when autoHeight is false
  density: number; // Multiplier on character sampling / font fill (0.5 - 1.5)
  fontSizeScale: number; // Character size scaling inside cell (0.75 - 1.35)

  // Image adjustments
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  gamma: number; // 0.3 to 2.8
  sharpness: number; // 0 to 100
  invert: boolean;

  // Framing
  zoom: number; // 1.0 to 4.0
  panX: number; // -1.0 to 1.0
  panY: number; // -1.0 to 1.0
  cropMode: CropMode;
  aspectLock: boolean;

  // Color
  colorMode: ColorMode;
  foregroundColor: string; // hex
  backgroundColor: string; // hex
  saturation: number; // 0 to 200 (color mode)
}

export interface StudioPreset {
  id: string;
  label: string;
  description: string;
  settings: Partial<AsciiSettings>;
}

export interface UserPreferences {
  qualityMode: QualityMode;
  rendererBackend: RendererBackend;
  showPerfOverlay: boolean;
  lastSettings: AsciiSettings;
}

export interface LoadedMedia {
  kind: MediaKind;
  name: string;
  mimeType: string;
  sizeBytes: number;
  objectUrl: string;
  width: number;
  height: number;
  duration?: number; // seconds, video only
  file: File;
}

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface GridMetrics {
  cols: number;
  rows: number;
  charAspect: number; // width / height ratio of a single rendered monospace cell
}

export interface AsciiFrameData {
  cols: number;
  rows: number;
  ramp: string;
  charIndices: Uint16Array;
  colorRGB: Uint8ClampedArray; // length = cols * rows * 3
  luminance: Uint8Array; // length = cols * rows
  colorMode: ColorMode;
  foregroundColor: string;
  backgroundColor: string;
  fontSizeScale: number;
  processingMs: number;
}

export interface VideoExportFormat {
  id: string;
  label: string;
  mimeType: string;
  extension: string;
  container: "webm" | "mp4";
  supportsAudio: boolean;
  note?: string;
}

export interface BrowserCapabilities {
  offscreenCanvas: boolean;
  webgl2: boolean;
  webWorker: boolean;
  requestVideoFrameCallback: boolean;
  canvasCaptureStream: boolean;
  mediaRecorder: boolean;
  webCodecsVideoEncoder: boolean;
  webCodecsAudioEncoder: boolean;
  webAudio: boolean;
  mediaElementCaptureStream: boolean;
  supportedVideoFormats: VideoExportFormat[];
  preferredVideoFormatId: string | null;
  clipboardWriteText: boolean;
}

export interface ExportProgress {
  stage: "preparing" | "encoding" | "finalizing" | "done" | "cancelled" | "error";
  percent: number;
  elapsedMs: number;
  estimatedRemainingMs: number | null;
  framesProcessed: number;
  message: string;
}

export interface VideoExportOptions {
  format: VideoExportFormat;
  startTime: number;
  endTime: number;
  targetWidth: number;
  targetHeight: number;
  fps: number;
  preserveAudio: boolean;
  bitrateBps: number;
  settings: AsciiSettings;
  qualityMode: QualityMode;
  charAspect: number;
  videoAudioVolume?: number;
  videoAudioMuted?: boolean;
  includeWatermark?: boolean;
  animation?: import("./asciiAnimations").AnimationSettings;
  audioClips?: import("./timelineTypes").AudioClip[];
  audioAssets?: import("./timelineTypes").AudioAsset[];
  textClips?: import("./timelineTypes").TextOverlayClip[];
}

export interface ImageExportOptions {
  scale: 1 | 2 | 4;
  transparentBackground: boolean;
  customWidth?: number;
  includeWatermark?: boolean;
}

export interface AppError {
  id: string;
  title: string;
  detail: string;
  severity: "error" | "warning" | "info";
}

export interface PerformanceStats {
  fps: number;
  processMs: number;
  renderMs: number;
  cols: number;
  rows: number;
  backend: ActiveRendererBackend;
  adaptiveScale: number;
  droppedFrames: number;
  usingWorker: boolean;
}
