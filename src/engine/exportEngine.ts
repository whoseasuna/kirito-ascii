import {
  applyAsciiAnimation,
  applyTimelineAnimation,
  type AnimationSettings,
} from "./asciiAnimations";
import {
  AsciiBufferPool,
  computeCropRect,
  computeGridDimensions,
  convertPixelsToAscii,
  frameToPlainText,
} from "./asciiCore";
import { measureCharAspect, renderAsciiToCanvas2D } from "./renderer";
import { renderTextOverlaysOnCanvas, renderWatermarkOnCanvas } from "./textRenderer";
import type {
  AsciiFrameData,
  ExportProgress,
  ImageExportOptions,
  VideoExportOptions,
} from "./types";

function sanitizeFilename(name: string): string {
  const base = name.replace(/\.[^/.]+$/, "");
  const clean = base.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return clean || "gs-art-ascii";
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Delay revocation slightly so Safari/mobile browsers finish starting the download
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Exports exact ASCII plain text as a local UTF-8 .txt file.
 */
export function exportFrameAsTxt(frame: AsciiFrameData, sourceFilename: string): string {
  const text = frameToPlainText(frame);
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const filename = `${sanitizeFilename(sourceFilename)}-ascii.txt`;
  triggerBlobDownload(blob, filename);
  return filename;
}

/**
 * Copies real ASCII text to clipboard with safe execCommand fallback.
 */
export async function copyFrameTextToClipboard(frame: AsciiFrameData): Promise<boolean> {
  const text = frameToPlainText(frame);
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy fallback
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Exports a high-resolution PNG of the current ASCII frame directly on-device.
 */
export async function exportFrameAsPng(
  frame: AsciiFrameData,
  sourceFilename: string,
  options: ImageExportOptions
): Promise<{ filename: string; width: number; height: number; blob: Blob }> {
  const charAspect = measureCharAspect();
  const baseCellW = 10; // crisp glyph base width at 1x
  const baseWidth = options.customWidth ?? Math.round(frame.cols * baseCellW * options.scale);
  const clampedWidth = Math.min(8192, Math.max(320, baseWidth));
  const cellW = clampedWidth / frame.cols;
  const cellH = cellW / charAspect;
  const targetHeight = Math.min(8192, Math.max(120, Math.round(cellH * frame.rows)));

  const canvas = document.createElement("canvas");
  const { width, height } = renderAsciiToCanvas2D(canvas, frame, {
    targetWidth: clampedWidth,
    targetHeight,
    charAspect,
    transparentBackground: options.transparentBackground,
    devicePixelRatio: 1,
  });

  if (options.includeWatermark) {
    const outCtx = canvas.getContext("2d");
    if (outCtx) {
      renderWatermarkOnCanvas(outCtx, width, height);
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error("Browser failed to encode the PNG image (canvas may exceed memory limits)."));
      },
      "image/png"
    );
  });

  const filename = `${sanitizeFilename(sourceFilename)}-ascii-${width}x${height}.png`;
  triggerBlobDownload(blob, filename);

  // Release canvas memory promptly
  canvas.width = 0;
  canvas.height = 0;

  return { filename, width, height, blob };
}

export interface VideoExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  hasAudio: boolean;
  audioWarning?: string;
}

/**
 * Exports local ASCII video using MediaRecorder + canvas.captureStream() with
 * Web Audio local track capture for preserving original audio without playback bleed.
 * Supports full video or custom [startTime, endTime] segment, real progress, and safe cancellation.
 */
export async function exportAsciiVideoLocally(
  objectUrl: string,
  sourceFilename: string,
  options: VideoExportOptions,
  signal: AbortSignal,
  onProgress: (progress: ExportProgress) => void
): Promise<VideoExportResult> {
  const startWall = performance.now();

  if (typeof MediaRecorder === "undefined") {
    throw new Error("This browser does not support local video recording (MediaRecorder API).");
  }

  const probeCanvas = document.createElement("canvas");
  if (typeof probeCanvas.captureStream !== "function") {
    throw new Error("This browser does not support canvas.captureStream() for local video export.");
  }

  if (options.preserveAudio && !options.format.supportsAudio) {
    throw new Error(
      `Selected format (${options.format.label}) does not support audio tracks in this browser. Select an audio-capable format or disable audio preservation.`
    );
  }

  onProgress({
    stage: "preparing",
    percent: 0,
    elapsedMs: 0,
    estimatedRemainingMs: null,
    framesProcessed: 0,
    message: "Loading local video stream for export…",
  });

  const video = document.createElement("video");
  video.src = objectUrl;
  video.playsInline = true;
  video.crossOrigin = "anonymous";
  video.preload = "auto";
  // Do NOT set video.muted = true when capturing via Web Audio API, otherwise some browsers output silence!
  video.muted = !options.preserveAudio;
  video.volume = 1.0;

  // Keep video attached hidden so mobile Safari / Chrome decode frames reliably
  video.style.position = "fixed";
  video.style.left = "-9999px";
  video.style.width = "1px";
  video.style.height = "1px";
  video.style.opacity = "0";
  video.style.pointerEvents = "none";
  document.body.appendChild(video);

  let audioCtx: AudioContext | null = null;
  let audioSource: MediaElementAudioSourceNode | null = null;
  let videoGainNode: GainNode | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  const externalAudioEntries: Array<{
    clip: NonNullable<VideoExportOptions["audioClips"]>[number];
    el: HTMLAudioElement;
    source: MediaElementAudioSourceNode;
    gain: GainNode;
    duration: number;
  }> = [];
  let recorder: MediaRecorder | null = null;
  let canvasStream: MediaStream | null = null;
  let combinedStream: MediaStream | null = null;
  let rafId = 0;
  let rvfcId = 0;

  const sampleCanvas = document.createElement("canvas");
  const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
  const exportCanvas = document.createElement("canvas");
  const pool = new AsciiBufferPool();

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    if (
      rvfcId &&
      typeof (video as HTMLVideoElement & { cancelVideoFrameCallback?: (id: number) => void })
        .cancelVideoFrameCallback === "function"
    ) {
      try {
        (
          video as HTMLVideoElement & { cancelVideoFrameCallback: (id: number) => void }
        ).cancelVideoFrameCallback(rvfcId);
      } catch {
        // Ignore
      }
    }
    try {
      video.pause();
    } catch {
      // Ignore
    }
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // Ignore
      }
    }
    canvasStream?.getTracks().forEach((t) => t.stop());
    combinedStream?.getTracks().forEach((t) => t.stop());
    audioDest?.stream.getTracks().forEach((t) => t.stop());
    try {
      audioSource?.disconnect();
      videoGainNode?.disconnect();
    } catch {
      // Ignore
    }
    for (const entry of externalAudioEntries) {
      try {
        entry.el.pause();
        entry.source.disconnect();
        entry.gain.disconnect();
        entry.el.removeAttribute("src");
        entry.el.load();
      } catch {
        // Ignore
      }
    }
    externalAudioEntries.length = 0;
    if (audioCtx && audioCtx.state !== "closed") {
      audioCtx.close().catch(() => {});
    }
    video.removeAttribute("src");
    video.load();
    if (video.parentNode) video.parentNode.removeChild(video);
    sampleCanvas.width = 0;
    sampleCanvas.height = 0;
    exportCanvas.width = 0;
    exportCanvas.height = 0;
    pool.dispose();
  };

  if (signal.aborted) {
    cleanup();
    throw new DOMException("Export cancelled", "AbortError");
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        video.removeEventListener("loadeddata", onLoaded);
        video.removeEventListener("error", onErr);
        resolve();
      };
      const onErr = () => {
        video.removeEventListener("loadeddata", onLoaded);
        video.removeEventListener("error", onErr);
        reject(new Error("Failed to decode source video for export."));
      };
      if (video.readyState >= 2) {
        resolve();
      } else {
        video.addEventListener("loadeddata", onLoaded);
        video.addEventListener("error", onErr);
      }
    });

    if (signal.aborted) throw new DOMException("Export cancelled", "AbortError");

    const naturalW = video.videoWidth || 1;
    const naturalH = video.videoHeight || 1;
    const totalDuration = video.duration || 0;
    const startTime = Math.max(0, Math.min(options.startTime, totalDuration));
    const endTime = Math.max(startTime + 0.1, Math.min(options.endTime, totalDuration));
    const exportDuration = endTime - startTime;

    // Seek to segment start
    if (startTime > 0.02) {
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener("seeked", onSeeked);
          resolve();
        };
        video.addEventListener("seeked", onSeeked);
        video.currentTime = startTime;
      });
    }

    if (signal.aborted) throw new DOMException("Export cancelled", "AbortError");

    // Prepare export canvas dimensions (even numbers for H.264/VP9 compatibility)
    const outW = Math.max(16, Math.round(options.targetWidth / 2) * 2);
    const outH = Math.max(16, Math.round(options.targetHeight / 2) * 2);
    exportCanvas.width = outW;
    exportCanvas.height = outH;

    // Draw helper applying inline timeline animation (inside natural video duration, audio intact)
    const drawFrameWithOverlays = (frameToDraw: AsciiFrameData, timeSec: number) => {
      const animated = applyTimelineAnimation(
        frameToDraw,
        options.animation,
        timeSec - startTime,
        exportDuration
      );
      renderAsciiToCanvas2D(exportCanvas, animated, {
        targetWidth: outW,
        targetHeight: outH,
        charAspect: options.charAspect,
        transparentBackground: false,
        devicePixelRatio: 1,
      });

      const outCtx = exportCanvas.getContext("2d");
      if (outCtx) {
        if (options.textClips && options.textClips.length > 0) {
          renderTextOverlaysOnCanvas(outCtx, outW, outH, options.textClips, timeSec, null);
        }
        if (options.includeWatermark !== false) {
          renderWatermarkOnCanvas(outCtx, outW, outH);
        }
      }
    };

    const renderCurrentFrame = () => {
      if (!sampleCtx) return;
      const crop = computeCropRect(
        naturalW,
        naturalH,
        options.settings.zoom,
        options.settings.panX,
        options.settings.panY,
        options.settings.cropMode
      );
      const { cols, rows } = computeGridDimensions(
        crop.sw,
        crop.sh,
        options.settings,
        options.charAspect,
        options.qualityMode
      );

      if (sampleCanvas.width !== cols || sampleCanvas.height !== rows) {
        sampleCanvas.width = cols;
        sampleCanvas.height = rows;
      }

      sampleCtx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, cols, rows);
      const imgData = sampleCtx.getImageData(0, 0, cols, rows);
      const frame = convertPixelsToAscii(imgData.data, cols, rows, options.settings, pool);
      drawFrameWithOverlays(frame, video.currentTime);
    };

    renderCurrentFrame();

    // Capture video stream from export canvas
    canvasStream = exportCanvas.captureStream(options.fps);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    // Audio preservation & multi-track mixing via Web Audio API (silent to speakers).
    // Video muting ONLY affects the video element's own audio track — never uploaded music clips.
    let hasAudio = false;
    let audioWarning: string | undefined;

    const allClips = options.audioClips ?? [];
    const assetMap = new Map((options.audioAssets ?? []).map((a) => [a.id, a]));

    const computeVideoDirectGain = (): number => {
      if (options.videoAudioMuted) return 0;
      return Math.max(0, Math.min(1.5, options.videoAudioVolume ?? 1));
    };

    if (options.preserveAudio) {
      try {
        const AudioCtxCtor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

        if (!AudioCtxCtor) {
          throw new Error("Web Audio API is unavailable in this browser.");
        }

        audioCtx = new AudioCtxCtor();
        if (audioCtx.state === "suspended") {
          await audioCtx.resume();
        }
        audioDest = audioCtx.createMediaStreamDestination();

        // Connect original video audio through its own controllable gain node
        audioSource = audioCtx.createMediaElementSource(video);
        videoGainNode = audioCtx.createGain();
        videoGainNode.gain.value = computeVideoDirectGain();
        audioSource.connect(videoGainNode);
        videoGainNode.connect(audioDest);

        // Connect ALL timeline audio clips (uploaded music + extracted video audio) independently
        for (const clip of allClips) {
          const asset = assetMap.get(clip.assetId);
          if (!asset || clip.muted || clip.volume <= 0) continue;
          const el = document.createElement("audio");
          el.preload = "auto";
          el.src = asset.objectUrl;
          el.crossOrigin = "anonymous";
          const source = audioCtx.createMediaElementSource(el);
          const gain = audioCtx.createGain();
          gain.gain.value = Math.max(0, Math.min(1.5, clip.volume));
          source.connect(gain);
          gain.connect(audioDest);
          externalAudioEntries.push({ clip, el, source, gain, duration: asset.duration });
        }

        const audioTracks = audioDest.stream.getAudioTracks();
        if (audioTracks.length > 0) {
          for (const t of audioTracks) tracks.push(t);
          hasAudio = true;
        } else {
          throw new Error("Could not extract an audio track from the source video.");
        }
      } catch (audioErr) {
        // Fallback: try video.captureStream() if available
        try {
          const capVideo = video as HTMLVideoElement & {
            captureStream?: () => MediaStream;
            mozCaptureStream?: () => MediaStream;
          };
          const vStream = capVideo.captureStream?.() ?? capVideo.mozCaptureStream?.();
          const aTracks = vStream?.getAudioTracks() ?? [];
          if (aTracks.length > 0) {
            for (const t of aTracks) tracks.push(t);
            hasAudio = true;
          } else {
            audioWarning =
              audioErr instanceof Error
                ? audioErr.message
                : "Audio capture was unavailable in this browser.";
          }
        } catch {
          audioWarning =
            audioErr instanceof Error
              ? audioErr.message
              : "Audio capture was unavailable in this browser.";
        }
      }

      if (!hasAudio) {
        throw new Error(
          `Audio preservation was requested, but this browser could not capture audio locally (${audioWarning ?? "no audio track found"}). Disable "Preserve original audio" to export a silent video.`
        );
      }
    }

    const syncExportAudio = (t: number) => {
      if (videoGainNode && audioCtx) {
        videoGainNode.gain.setValueAtTime(computeVideoDirectGain(), audioCtx.currentTime);
      }
      for (const entry of externalAudioEntries) {
        const end = entry.clip.startTime + entry.clip.duration;
        if (t >= entry.clip.startTime && t < end) {
          const desired = Math.max(
            0,
            Math.min(entry.duration - 0.02, entry.clip.sourceOffset + (t - entry.clip.startTime))
          );
          if (Math.abs(entry.el.currentTime - desired) > 0.25) {
            try {
              entry.el.currentTime = desired;
            } catch {
              // Ignore seek while buffering
            }
          }
          if (entry.el.paused) {
            entry.el.play().catch(() => {});
          }
        } else if (!entry.el.paused) {
          entry.el.pause();
        }
      }
    };

    combinedStream = new MediaStream(tracks);

    const recorderOptions: MediaRecorderOptions = {
      videoBitsPerSecond: options.bitrateBps,
    };
    if (options.format.mimeType) {
      recorderOptions.mimeType = options.format.mimeType;
    }

    try {
      recorder = new MediaRecorder(combinedStream, recorderOptions);
    } catch {
      // Try without explicit bitrate/mimeType only if browser rejects options
      recorder = new MediaRecorder(combinedStream);
    }

    const chunks: BlobPart[] = [];
    let recorderError: Error | null = null;

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    recorder.onerror = () => {
      recorderError = new Error("Video encoder encountered an error during local recording.");
    };

    const stoppedPromise = new Promise<void>((resolve) => {
      if (!recorder) {
        resolve();
        return;
      }
      recorder.onstop = () => resolve();
    });

    recorder.start(250);

    let framesProcessed = 0;
    const encodeStart = performance.now();

    onProgress({
      stage: "encoding",
      percent: 0,
      elapsedMs: encodeStart - startWall,
      estimatedRemainingMs: exportDuration * 1000,
      framesProcessed: 0,
      message: "Encoding ASCII video locally…",
    });

    // Start real-time playback synchronized with recorder (animations apply inline at exact video timestamps)
    await video.play();

    await new Promise<void>((resolve, reject) => {
      let finished = false;
      const finish = (err?: Error) => {
        if (finished) return;
        finished = true;
        signal.removeEventListener("abort", onAbort);
        video.removeEventListener("ended", onEnded);
        if (err) reject(err);
        else resolve();
      };

      const onAbort = () => finish(new DOMException("Export cancelled", "AbortError"));
      const onEnded = () => {
        renderCurrentFrame();
        finish();
      };

      signal.addEventListener("abort", onAbort);
      video.addEventListener("ended", onEnded);

      const step = () => {
        if (finished) return;
        if (signal.aborted) {
          finish(new DOMException("Export cancelled", "AbortError"));
          return;
        }
        if (recorderError) {
          finish(recorderError);
          return;
        }

        const current = video.currentTime;
        if (current >= endTime - 0.02 || video.ended) {
          renderCurrentFrame();
          finish();
          return;
        }

        syncExportAudio(current);
        renderCurrentFrame();
        framesProcessed += 1;

        const progressRatio = Math.min(1, Math.max(0, (current - startTime) / exportDuration));
        const elapsed = performance.now() - encodeStart;
        const eta = progressRatio > 0.03 ? elapsed * ((1 - progressRatio) / progressRatio) : null;

        onProgress({
          stage: "encoding",
          percent: Math.round(progressRatio * 96),
          elapsedMs: performance.now() - startWall,
          estimatedRemainingMs: eta,
          framesProcessed,
          message: `Encoding frame ${framesProcessed} (${Math.round(progressRatio * 100)}%)`,
        });

        const rvfcVideo = video as HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: () => void) => number;
        };
        if (typeof rvfcVideo.requestVideoFrameCallback === "function") {
          rvfcId = rvfcVideo.requestVideoFrameCallback(step);
        } else {
          rafId = requestAnimationFrame(step);
        }
      };

      const rvfcVideo = video as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: () => void) => number;
      };
      if (typeof rvfcVideo.requestVideoFrameCallback === "function") {
        rvfcId = rvfcVideo.requestVideoFrameCallback(step);
      } else {
        rafId = requestAnimationFrame(step);
      }
    });

    video.pause();

    onProgress({
      stage: "finalizing",
      percent: 98,
      elapsedMs: performance.now() - startWall,
      estimatedRemainingMs: 500,
      framesProcessed,
      message: "Finalizing local video file…",
    });

    if (recorder.state !== "inactive") {
      recorder.stop();
    }
    await stoppedPromise;

    if (signal.aborted) {
      throw new DOMException("Export cancelled", "AbortError");
    }

    const mimeType = recorder.mimeType || options.format.mimeType || "video/webm";
    const blob = new Blob(chunks, { type: mimeType });
    if (blob.size === 0) {
      throw new Error("Encoded video file is empty. Your browser may not support this codec configuration.");
    }

    const ext = mimeType.includes("mp4") ? "mp4" : "webm";
    const filename = `${sanitizeFilename(sourceFilename)}-ascii.${ext}`;

    onProgress({
      stage: "done",
      percent: 100,
      elapsedMs: performance.now() - startWall,
      estimatedRemainingMs: 0,
      framesProcessed,
      message: `Export complete (${filename})`,
    });

    return {
      blob,
      filename,
      mimeType,
      hasAudio,
      audioWarning,
    };
  } finally {
    cleanup();
  }
}

/**
 * Exports a still ASCII image with selected Intro / Hold / Outro animation, text overlays,
 * watermark, and optional uploaded music tracks locally to a video file.
 */
export async function exportAnimatedImageAsVideoLocally(
  baseFrame: AsciiFrameData,
  sourceFilename: string,
  options: {
    format: VideoExportOptions["format"];
    targetWidth: number;
    targetHeight: number;
    fps: number;
    bitrateBps: number;
    charAspect: number;
    animation: AnimationSettings;
    includeWatermark: boolean;
    totalDurationSec?: number;
    startTime?: number;
    endTime?: number;
    textClips?: VideoExportOptions["textClips"];
    audioClips?: VideoExportOptions["audioClips"];
    audioAssets?: VideoExportOptions["audioAssets"];
    preserveAudio?: boolean;
  },
  signal: AbortSignal,
  onProgress: (progress: ExportProgress) => void
): Promise<VideoExportResult> {
  const startWall = performance.now();
  if (typeof MediaRecorder === "undefined") {
    throw new Error("This browser does not support local video recording (MediaRecorder API).");
  }

  const outW = Math.max(16, Math.round(options.targetWidth / 2) * 2);
  const outH = Math.max(16, Math.round(options.targetHeight / 2) * 2);
  const exportCanvas = document.createElement("canvas");
  exportCanvas.width = outW;
  exportCanvas.height = outH;

  if (typeof exportCanvas.captureStream !== "function") {
    throw new Error("This browser does not support canvas.captureStream() for video export.");
  }

  const drawFrame = (f: AsciiFrameData, timeSec: number) => {
    renderAsciiToCanvas2D(exportCanvas, f, {
      targetWidth: outW,
      targetHeight: outH,
      charAspect: options.charAspect,
      transparentBackground: false,
      devicePixelRatio: 1,
    });
    const ctx = exportCanvas.getContext("2d");
    if (ctx) {
      if (options.textClips && options.textClips.length > 0) {
        renderTextOverlaysOnCanvas(ctx, outW, outH, options.textClips, timeSec, null);
      }
      if (options.includeWatermark) {
        renderWatermarkOnCanvas(ctx, outW, outH);
      }
    }
  };

  const introSec = options.animation.intro !== "none" ? options.animation.introDuration : 0;
  const outroSec = options.animation.outro !== "none" ? options.animation.outroDuration : 0;
  const minAllowedDur = Math.max(5.0, introSec + outroSec);
  const requestedTotal =
    options.totalDurationSec !== undefined
      ? Math.max(minAllowedDur, options.totalDurationSec)
      : Math.max(minAllowedDur, introSec + options.animation.holdDuration + outroSec);
  const holdSec = Math.max(0, requestedTotal - introSec - outroSec);
  const fullDur = introSec + holdSec + outroSec;
  const clipStart = Math.max(0, Math.min(fullDur - 0.1, options.startTime ?? 0));
  const clipEnd = Math.max(clipStart + 0.1, Math.min(fullDur, options.endTime ?? fullDur));
  const exportDuration = clipEnd - clipStart;

  const sampleAt = (t: number): { frame: AsciiFrameData; label: string } => {
    if (t < introSec && options.animation.intro !== "none") {
      const p = Math.min(1, t / Math.max(0.05, introSec));
      return {
        frame: applyAsciiAnimation(baseFrame, options.animation.intro, p, t),
        label: "Encoding intro animation",
      };
    }
    if (t < introSec + holdSec) {
      return { frame: baseFrame, label: "Holding ASCII frame" };
    }
    if (options.animation.outro !== "none") {
      const p = Math.min(1, (t - introSec - holdSec) / Math.max(0.05, outroSec));
      return {
        frame: applyAsciiAnimation(baseFrame, options.animation.outro, 1 - p, t),
        label: "Encoding outro animation",
      };
    }
    return { frame: baseFrame, label: "Holding ASCII frame" };
  };

  drawFrame(sampleAt(clipStart).frame, clipStart);

  const canvasStream = exportCanvas.captureStream(options.fps);
  const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

  // Mix uploaded music clips if present and audio preservation is enabled
  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  const audioEntries: Array<{
    clip: NonNullable<VideoExportOptions["audioClips"]>[number];
    el: HTMLAudioElement;
    source: MediaElementAudioSourceNode;
    gain: GainNode;
    duration: number;
  }> = [];
  let hasAudio = false;

  const externalClips = (options.audioClips ?? []).filter((c) => !c.isFromVideo && !c.muted && c.volume > 0);
  if (options.preserveAudio && options.format.supportsAudio && externalClips.length > 0) {
    try {
      const AudioCtxCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtxCtor) {
        audioCtx = new AudioCtxCtor();
        if (audioCtx.state === "suspended") await audioCtx.resume();
        audioDest = audioCtx.createMediaStreamDestination();
        const assetMap = new Map((options.audioAssets ?? []).map((a) => [a.id, a]));
        for (const clip of externalClips) {
          const asset = assetMap.get(clip.assetId);
          if (!asset) continue;
          const el = document.createElement("audio");
          el.preload = "auto";
          el.src = asset.objectUrl;
          const source = audioCtx.createMediaElementSource(el);
          const gain = audioCtx.createGain();
          gain.gain.value = Math.max(0, Math.min(1.5, clip.volume));
          source.connect(gain);
          gain.connect(audioDest);
          audioEntries.push({ clip, el, source, gain, duration: asset.duration });
        }
        const aTracks = audioDest.stream.getAudioTracks();
        if (aTracks.length > 0) {
          for (const t of aTracks) tracks.push(t);
          hasAudio = true;
        }
      }
    } catch {
      // Proceed silently with video-only if audio graph fails
    }
  }

  const combinedStream = new MediaStream(tracks);
  const recorderOptions: MediaRecorderOptions = { videoBitsPerSecond: options.bitrateBps };
  if (options.format.mimeType) recorderOptions.mimeType = options.format.mimeType;

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(combinedStream, recorderOptions);
  } catch {
    recorder = new MediaRecorder(combinedStream);
  }

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  recorder.start(200);
  let framesProcessed = 0;
  const intervalMs = 1000 / Math.max(10, options.fps);
  const encodeStart = performance.now();

  try {
    while (true) {
      if (signal.aborted) throw new DOMException("Export cancelled", "AbortError");
      const elapsedSec = (performance.now() - encodeStart) / 1000;
      if (elapsedSec >= exportDuration) break;

      const t = clipStart + elapsedSec;
      for (const entry of audioEntries) {
        const end = entry.clip.startTime + entry.clip.duration;
        if (t >= entry.clip.startTime && t < end) {
          const desired = Math.max(
            0,
            Math.min(entry.duration - 0.02, entry.clip.sourceOffset + (t - entry.clip.startTime))
          );
          if (Math.abs(entry.el.currentTime - desired) > 0.25) {
            try {
              entry.el.currentTime = desired;
            } catch {
              // Ignore seek while buffering
            }
          }
          if (entry.el.paused) entry.el.play().catch(() => {});
        } else if (!entry.el.paused) {
          entry.el.pause();
        }
      }

      const { frame: frameToDraw, label } = sampleAt(t);
      drawFrame(frameToDraw, t);
      framesProcessed += 1;
      const pct = Math.min(96, Math.round((elapsedSec / exportDuration) * 96));
      onProgress({
        stage: "encoding",
        percent: pct,
        elapsedMs: performance.now() - startWall,
        estimatedRemainingMs: Math.max(0, (exportDuration - elapsedSec) * 1000),
        framesProcessed,
        message: `${label} (${pct}%)`,
      });

      await new Promise((r) => window.setTimeout(r, intervalMs));
    }

    onProgress({
      stage: "finalizing",
      percent: 98,
      elapsedMs: performance.now() - startWall,
      estimatedRemainingMs: 300,
      framesProcessed,
      message: "Finalizing local video file…",
    });

    recorder.stop();
    await stopped;

    const mimeType = recorder.mimeType || options.format.mimeType || "video/webm";
    const blob = new Blob(chunks, { type: mimeType });
    if (blob.size === 0) {
      throw new Error("Encoded video file is empty. Try selecting WebM format.");
    }
    const ext = mimeType.includes("mp4") ? "mp4" : "webm";
    const filename = `${sanitizeFilename(sourceFilename)}-animated-ascii.${ext}`;

    onProgress({
      stage: "done",
      percent: 100,
      elapsedMs: performance.now() - startWall,
      estimatedRemainingMs: 0,
      framesProcessed,
      message: `Export complete (${filename})`,
    });

    return { blob, filename, mimeType, hasAudio };
  } finally {
    if (recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // Ignore
      }
    }
    for (const entry of audioEntries) {
      try {
        entry.el.pause();
        entry.source.disconnect();
        entry.gain.disconnect();
        entry.el.removeAttribute("src");
        entry.el.load();
      } catch {
        // Ignore
      }
    }
    audioDest?.stream.getTracks().forEach((t) => t.stop());
    if (audioCtx && audioCtx.state !== "closed") {
      audioCtx.close().catch(() => {});
    }
    canvasStream.getTracks().forEach((t) => t.stop());
    combinedStream.getTracks().forEach((t) => t.stop());
    exportCanvas.width = 0;
    exportCanvas.height = 0;
  }
}
