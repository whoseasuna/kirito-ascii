export type TextFontFamily =
  | "IBM Plex Mono"
  | "IBM Plex Sans"
  | "Georgia"
  | "Courier New"
  | "Impact";

export type TextStylePreset = "clean" | "box" | "outline" | "terminal" | "editorial";

export type TextAlignMode = "left" | "center" | "right";

export interface AudioAsset {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  objectUrl: string;
  duration: number;
  isExtractedFromVideo: boolean;
  peaks: number[]; // Normalized 0..1 waveform bars (length ~120)
}

export interface AudioClip {
  id: string;
  assetId: string;
  label: string;
  isFromVideo: boolean;
  startTime: number; // Timeline position (seconds)
  duration: number; // Clip visible duration on timeline (seconds)
  sourceOffset: number; // Start offset inside source audio asset (seconds)
  sourceDuration: number; // Total duration of underlying source asset
  volume: number; // 0..1
  muted: boolean;
}

export interface TextOverlayClip {
  id: string;
  text: string;
  startTime: number; // Timeline start (seconds)
  duration: number; // Clip duration (seconds)
  x: number; // Normalized 0..100 horizontal anchor
  y: number; // Normalized 0..100 vertical anchor
  fontFamily: TextFontFamily;
  fontSize: number; // Base px relative to 720p canvas height
  bold: boolean;
  italic: boolean;
  align: TextAlignMode;
  stylePreset: TextStylePreset;
  color: string; // hex
  backgroundColor: string; // hex
  backgroundOpacity: number; // 0..1
}

export type SelectedClipRef =
  | { kind: "audio"; id: string }
  | { kind: "text"; id: string }
  | null;

export const FONT_FAMILY_OPTIONS: Array<{ id: TextFontFamily; label: string; css: string }> = [
  {
    id: "IBM Plex Mono",
    label: "Plex Mono",
    css: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "IBM Plex Sans",
    label: "Plex Sans",
    css: '"IBM Plex Sans", system-ui, -apple-system, sans-serif',
  },
  { id: "Georgia", label: "Georgia Serif", css: 'Georgia, "Times New Roman", serif' },
  { id: "Courier New", label: "Typewriter", css: '"Courier New", Courier, monospace' },
  { id: "Impact", label: "Display Heavy", css: 'Impact, "Arial Black", sans-serif' },
];

export const TEXT_STYLE_PRESETS: Array<{
  id: TextStylePreset;
  label: string;
  defaults: Partial<TextOverlayClip>;
}> = [
  {
    id: "clean",
    label: "Clean",
    defaults: {
      color: "#ececef",
      backgroundColor: "#0b0b0c",
      backgroundOpacity: 0,
      bold: false,
    },
  },
  {
    id: "box",
    label: "Box",
    defaults: {
      color: "#ececef",
      backgroundColor: "#0e0e10",
      backgroundOpacity: 0.85,
      bold: false,
    },
  },
  {
    id: "outline",
    label: "Outline",
    defaults: {
      color: "#ffffff",
      backgroundColor: "#000000",
      backgroundOpacity: 0,
      bold: true,
    },
  },
  {
    id: "terminal",
    label: "Terminal",
    defaults: {
      fontFamily: "IBM Plex Mono",
      color: "#d99b43",
      backgroundColor: "#0d0b08",
      backgroundOpacity: 0.9,
      bold: false,
    },
  },
  {
    id: "editorial",
    label: "Editorial",
    defaults: {
      fontFamily: "Georgia",
      color: "#181715",
      backgroundColor: "#ebe6dc",
      backgroundOpacity: 0.95,
      italic: false,
      bold: false,
    },
  },
];

export function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createDefaultTextClip(startTime: number, maxDuration: number): TextOverlayClip {
  const safeStart = Math.max(0, startTime);
  const remaining = Math.max(0.5, maxDuration - safeStart);
  const duration = Math.min(3.5, remaining);
  return {
    id: createId("txt"),
    text: "ASCII STUDIO",
    startTime: safeStart,
    duration,
    x: 50,
    y: 82,
    fontFamily: "IBM Plex Mono",
    fontSize: 40,
    bold: true,
    italic: false,
    align: "center",
    stylePreset: "box",
    color: "#ececef",
    backgroundColor: "#0e0e10",
    backgroundOpacity: 0.82,
  };
}

export function generateFallbackPeaks(seedLength = 96): number[] {
  const peaks: number[] = new Array(seedLength);
  for (let i = 0; i < seedLength; i++) {
    const t = i / seedLength;
    const wave =
      0.32 +
      0.24 * Math.abs(Math.sin(t * 21.7)) +
      0.18 * Math.abs(Math.cos(t * 47.3)) +
      0.14 * Math.sin(t * 7.1) ** 2;
    peaks[i] = Math.min(0.95, Math.max(0.12, wave));
  }
  return peaks;
}

/**
 * Decodes local audio file metadata + lightweight waveform peaks completely on-device.
 * Falls back cleanly if the file is very large or codec decoding is restricted.
 */
export async function probeLocalAudioFile(
  file: File,
  isExtractedFromVideo = false
): Promise<AudioAsset> {
  if (!file || file.size === 0) {
    throw new Error("The selected audio file is empty.");
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const duration = await new Promise<number>((resolve, reject) => {
      const audio = document.createElement("audio");
      audio.preload = "metadata";

      const cleanup = () => {
        audio.removeAttribute("src");
        audio.load();
      };

      const timeout = window.setTimeout(() => {
        cleanup();
        reject(new Error("Timed out reading audio metadata."));
      }, 12000);

      audio.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        const d = audio.duration;
        cleanup();
        if (!Number.isFinite(d) || d <= 0) {
          reject(new Error("Could not determine audio duration."));
          return;
        }
        resolve(d);
      };

      audio.onerror = () => {
        window.clearTimeout(timeout);
        cleanup();
        reject(
          new Error("Could not decode this audio file. Try MP3, WAV, M4A, OGG, or WebM audio.")
        );
      };

      audio.src = objectUrl;
    });

    // Decode waveform peaks only for reasonably sized files (<= 35 MB) to keep mobile memory safe
    let peaks = generateFallbackPeaks(96);
    if (file.size <= 35 * 1024 * 1024) {
      try {
        const AudioCtxCtor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtxCtor) {
          const ctx = new AudioCtxCtor();
          try {
            const buffer = await file.arrayBuffer();
            const decoded = await ctx.decodeAudioData(buffer.slice(0));
            peaks = extractPeaksFromBuffer(decoded, 96);
          } finally {
            ctx.close().catch(() => {});
          }
        }
      } catch {
        // Keep clean fallback waveform envelope if codec cannot decode via Web Audio
      }
    }

    return {
      id: createId("aud_asset"),
      name: file.name,
      mimeType: file.type || "audio/*",
      sizeBytes: file.size,
      objectUrl,
      duration,
      isExtractedFromVideo,
      peaks,
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function extractPeaksFromBuffer(audioBuffer: AudioBuffer, bars: number): number[] {
  const channel = audioBuffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(channel.length / bars));
  const peaks: number[] = new Array(bars);
  let maxPeak = 0.01;

  for (let i = 0; i < bars; i++) {
    const start = i * blockSize;
    const end = Math.min(channel.length, start + blockSize);
    const step = Math.max(1, Math.floor((end - start) / 128));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j += step) {
      const v = Math.abs(channel[j] ?? 0);
      if (v > sum) sum = v;
      count++;
    }
    const peak = count > 0 ? sum : 0;
    peaks[i] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => Math.max(0.08, Math.min(1, p / maxPeak)));
}
