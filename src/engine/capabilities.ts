import type { BrowserCapabilities, VideoExportFormat } from "./types";

const CANDIDATE_FORMATS: Array<{
  id: string;
  label: string;
  mimeType: string;
  extension: string;
  container: "webm" | "mp4";
  supportsAudio: boolean;
  note?: string;
}> = [
  {
    id: "mp4-avc-aac",
    label: "MP4 (H.264 + AAC)",
    mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    extension: "mp4",
    container: "mp4",
    supportsAudio: true,
    note: "Native browser MP4 recording",
  },
  {
    id: "mp4-avc",
    label: "MP4 (H.264)",
    mimeType: "video/mp4;codecs=avc1.42E01E",
    extension: "mp4",
    container: "mp4",
    supportsAudio: false,
    note: "Video track only via MediaRecorder",
  },
  {
    id: "mp4-generic",
    label: "MP4 (Default)",
    mimeType: "video/mp4",
    extension: "mp4",
    container: "mp4",
    supportsAudio: true,
    note: "Browser-selected MP4 codecs",
  },
  {
    id: "webm-vp9-opus",
    label: "WebM (VP9 + Opus)",
    mimeType: "video/webm;codecs=vp9,opus",
    extension: "webm",
    container: "webm",
    supportsAudio: true,
    note: "High quality, broad desktop compatibility",
  },
  {
    id: "webm-vp8-opus",
    label: "WebM (VP8 + Opus)",
    mimeType: "video/webm;codecs=vp8,opus",
    extension: "webm",
    container: "webm",
    supportsAudio: true,
    note: "Fast encoding and strong compatibility",
  },
  {
    id: "webm-vp9",
    label: "WebM (VP9)",
    mimeType: "video/webm;codecs=vp9",
    extension: "webm",
    container: "webm",
    supportsAudio: false,
    note: "Video track only",
  },
  {
    id: "webm-generic",
    label: "WebM (Default)",
    mimeType: "video/webm",
    extension: "webm",
    container: "webm",
    supportsAudio: true,
    note: "Browser-selected WebM codecs",
  },
];

let cachedCapabilities: BrowserCapabilities | null = null;

export function detectBrowserCapabilities(forceRefresh = false): BrowserCapabilities {
  if (typeof window === "undefined") {
    return {
      offscreenCanvas: false,
      webgl2: false,
      webWorker: false,
      requestVideoFrameCallback: false,
      canvasCaptureStream: false,
      mediaRecorder: false,
      webCodecsVideoEncoder: false,
      webCodecsAudioEncoder: false,
      webAudio: false,
      mediaElementCaptureStream: false,
      supportedVideoFormats: [],
      preferredVideoFormatId: null,
      clipboardWriteText: false,
    };
  }

  if (cachedCapabilities && !forceRefresh) return cachedCapabilities;

  const offscreenCanvas = typeof OffscreenCanvas !== "undefined";
  const webWorker = typeof Worker !== "undefined";

  let webgl2 = false;
  try {
    const testCanvas = document.createElement("canvas");
    const gl = testCanvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false });
    webgl2 = Boolean(gl);
    if (gl) {
      const loseCtx = gl.getExtension("WEBGL_lose_context");
      loseCtx?.loseContext();
    }
  } catch {
    webgl2 = false;
  }

  const testVideo = document.createElement("video");
  const requestVideoFrameCallback =
    typeof (testVideo as HTMLVideoElement & { requestVideoFrameCallback?: unknown })
      .requestVideoFrameCallback === "function";
  const mediaElementCaptureStream =
    typeof (testVideo as HTMLVideoElement & { captureStream?: unknown }).captureStream ===
      "function" ||
    typeof (testVideo as HTMLVideoElement & { mozCaptureStream?: unknown }).mozCaptureStream ===
      "function";

  const testCanvas = document.createElement("canvas");
  const canvasCaptureStream = typeof testCanvas.captureStream === "function";

  const mediaRecorder =
    typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function";

  const supportedVideoFormats: VideoExportFormat[] = [];
  if (mediaRecorder) {
    for (const candidate of CANDIDATE_FORMATS) {
      try {
        if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
          supportedVideoFormats.push(candidate);
        }
      } catch {
        // Ignore invalid MIME queries
      }
    }
    // If isTypeSupported returned nothing but MediaRecorder exists, offer fallback
    if (supportedVideoFormats.length === 0) {
      supportedVideoFormats.push({
        id: "browser-default",
        label: "Browser Default Video",
        mimeType: "",
        extension: "webm",
        container: "webm",
        supportsAudio: true,
        note: "Container chosen automatically by browser",
      });
    }
  }

  // Prefer MP4 (H.264 + AAC) when natively supported; fallback to MP4 default, WebM VP9+Opus, or first audio-capable format
  const preferred =
    supportedVideoFormats.find((f) => f.id === "mp4-avc-aac") ??
    supportedVideoFormats.find((f) => f.id === "mp4-generic") ??
    supportedVideoFormats.find((f) => f.id === "webm-vp9-opus") ??
    supportedVideoFormats.find((f) => f.supportsAudio) ??
    supportedVideoFormats[0] ??
    null;

  const webAudio =
    typeof AudioContext !== "undefined" ||
    typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext !==
      "undefined";

  const webCodecsVideoEncoder = typeof VideoEncoder !== "undefined";
  const webCodecsAudioEncoder = typeof AudioEncoder !== "undefined";
  const clipboardWriteText =
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard !== "undefined" &&
    typeof navigator.clipboard.writeText === "function";

  cachedCapabilities = {
    offscreenCanvas,
    webgl2,
    webWorker,
    requestVideoFrameCallback,
    canvasCaptureStream,
    mediaRecorder,
    webCodecsVideoEncoder,
    webCodecsAudioEncoder,
    webAudio,
    mediaElementCaptureStream,
    supportedVideoFormats,
    preferredVideoFormatId: preferred ? preferred.id : null,
    clipboardWriteText,
  };

  return cachedCapabilities;
}

export interface FormatCheckResult {
  exportable: boolean;
  reason: string;
  supportsAudio: boolean;
}

/**
 * Performs a real pre-flight check on a VideoExportFormat before the user clicks Export:
 * verifies MediaRecorder.isTypeSupported() AND attempts a dry-run MediaRecorder constructor
 * on a tiny 16x16 canvas stream (immediately disposed) to catch false positives.
 */
export function checkVideoFormatExportable(
  format: VideoExportFormat | null,
  preserveAudio: boolean
): FormatCheckResult {
  if (typeof window === "undefined") {
    return { exportable: false, reason: "Export requires a browser environment.", supportsAudio: false };
  }
  if (!format) {
    return { exportable: false, reason: "No export format selected.", supportsAudio: false };
  }
  if (typeof MediaRecorder === "undefined") {
    return {
      exportable: false,
      reason: "MediaRecorder API is not supported in this browser.",
      supportsAudio: false,
    };
  }

  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  if (typeof canvas.captureStream !== "function") {
    return {
      exportable: false,
      reason: "canvas.captureStream() is not supported in this browser.",
      supportsAudio: false,
    };
  }

  if (format.mimeType) {
    try {
      if (
        typeof MediaRecorder.isTypeSupported === "function" &&
        !MediaRecorder.isTypeSupported(format.mimeType)
      ) {
        return {
          exportable: false,
          reason: `${format.label} is not supported by this browser.`,
          supportsAudio: format.supportsAudio,
        };
      }
    } catch {
      return {
        exportable: false,
        reason: `${format.label} could not be validated by this browser.`,
        supportsAudio: format.supportsAudio,
      };
    }
  }

  // Dry-run MediaRecorder construction on a tiny temporary stream to catch codec rejections
  let stream: MediaStream | null = null;
  try {
    stream = canvas.captureStream(15);
    const opts: MediaRecorderOptions = format.mimeType ? { mimeType: format.mimeType } : {};
    const probe = new MediaRecorder(stream, opts);
    void probe.state;
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Unsupported codec";
    return {
      exportable: false,
      reason: `${format.label} cannot be initialized for export (${detail}).`,
      supportsAudio: format.supportsAudio,
    };
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
    canvas.width = 0;
    canvas.height = 0;
  }

  if (preserveAudio && !format.supportsAudio) {
    return {
      exportable: false,
      reason: `${format.label} is video-only. Uncheck "Preserve audio tracks" or choose a format with audio support.`,
      supportsAudio: false,
    };
  }

  return {
    exportable: true,
    reason:
      preserveAudio && format.supportsAudio
        ? `${format.label} verified — ready to export locally with audio.`
        : `${format.label} verified — ready to export locally (video only).`,
    supportsAudio: format.supportsAudio,
  };
}

export function isLowPowerDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const cores = navigator.hardwareConcurrency ?? 4;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  return isMobile || cores <= 4 || (typeof memory === "number" && memory <= 4);
}
