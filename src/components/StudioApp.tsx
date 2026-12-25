"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Link2, X } from "lucide-react";
import {
  applyAsciiAnimation,
  applyTimelineAnimation,
  DEFAULT_ANIMATION_SETTINGS,
  hasActiveAnimation,
  type AnimationSettings,
} from "@/engine/asciiAnimations";
import {
  computeCropRect,
  computeGridDimensions,
  DEFAULT_CHAR_ASPECT,
} from "@/engine/asciiCore";
import { AudioClipPlayer, splitAudioClip } from "@/engine/audioSync";
import { detectBrowserCapabilities, isLowPowerDevice } from "@/engine/capabilities";
import { copyFrameTextToClipboard } from "@/engine/exportEngine";
import { loadLocalMediaFile } from "@/engine/mediaLoader";
import {
  clearPreferences,
  DEFAULT_PREFERENCES,
  loadPreferences,
  savePreferences,
} from "@/engine/preferences";
import { DEFAULT_SETTINGS, STUDIO_PRESETS } from "@/engine/presets";
import { measureCharAspect, renderAsciiToCanvas2D } from "@/engine/renderer";
import {
  createDefaultTextClip,
  createId,
  generateFallbackPeaks,
  probeLocalAudioFile,
  type AudioAsset,
  type AudioClip,
  type SelectedClipRef,
  type TextOverlayClip,
} from "@/engine/timelineTypes";
import { WebGL2AsciiRenderer } from "@/engine/webglRenderer";
import { AsciiWorkerClient } from "@/engine/workerClient";
import type {
  ActiveRendererBackend,
  AppError,
  AsciiFrameData,
  AsciiSettings,
  BrowserCapabilities,
  LoadedMedia,
  MediaKind,
  PerformanceStats,
  QualityMode,
  RendererBackend,
  ViewMode,
} from "@/engine/types";
import {
  fetchSharedCreation,
  getShareIdFromLocation,
} from "@/engine/share";
import {
  getTextShareFromLocation,
  type AsciiTextSharePayload,
} from "@/engine/asciiText";
import ControlPanel from "./ControlPanel";
import EditTimeline from "./EditTimeline";
import ExportDialog from "./ExportDialog";
import PreviewStage from "./PreviewStage";
import SettingsDrawer from "./SettingsDrawer";
import ShareDialog from "./ShareDialog";
import AsciiTextStudio from "./AsciiTextStudio";
import TopBar from "./TopBar";
import VideoTimeline from "./VideoTimeline";

const EMPTY_STATS: PerformanceStats = {
  fps: 0,
  processMs: 0,
  renderMs: 0,
  cols: 0,
  rows: 0,
  backend: "canvas2d",
  adaptiveScale: 1.0,
  droppedFrames: 0,
  usingWorker: false,
};

const EMPTY_CAPABILITIES: BrowserCapabilities = {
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

export default function StudioApp() {
  const [mode, setMode] = useState<MediaKind>("image");
  const [media, setMedia] = useState<LoadedMedia | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("ascii");
  const [settings, setSettings] = useState<AsciiSettings>(DEFAULT_SETTINGS);
  const [activePresetId, setActivePresetId] = useState<string | null>("default");
  const [qualityMode, setQualityMode] = useState<QualityMode>(DEFAULT_PREFERENCES.qualityMode);
  const [rendererBackend, setRendererBackend] = useState<RendererBackend>(
    DEFAULT_PREFERENCES.rendererBackend
  );
  const [showPerfOverlay, setShowPerfOverlay] = useState<boolean>(
    DEFAULT_PREFERENCES.showPerfOverlay
  );
  const [activeBackend, setActiveBackend] = useState<ActiveRendererBackend>("canvas2d");
  const [capabilities, setCapabilities] = useState<BrowserCapabilities>(EMPTY_CAPABILITIES);
  const [stats, setStats] = useState<PerformanceStats>(EMPTY_STATS);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [copiedRecently, setCopiedRecently] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [textAsciiOpen, setTextAsciiOpen] = useState(false);
  const [textAsciiInitial, setTextAsciiInitial] = useState<AsciiTextSharePayload | null>(null);
  const [sharedBanner, setSharedBanner] = useState<{ id: string; name: string } | null>(null);
  const [exportSession, setExportSession] = useState(0);
  const [exportFrameSnapshot, setExportFrameSnapshot] = useState<AsciiFrameData | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  // Video UI state (updated throttled, never per rendered frame)
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [videoAudioVolume, setVideoAudioVolume] = useState(1.0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [segmentStart, setSegmentStart] = useState(0);
  const [segmentEnd, setSegmentEnd] = useState(0);
  const [showSegmentControls, setShowSegmentControls] = useState(false);
  const [splitRevealKey, setSplitRevealKey] = useState(0);
  const [includeWatermark, setIncludeWatermark] = useState(true);
  const [animation, setAnimation] = useState<AnimationSettings>(DEFAULT_ANIMATION_SETTINGS);
  const animPreviewRafRef = useRef<number>(0);

  // Multi-track timeline state (100% local audio & text overlays)
  const [audioAssets, setAudioAssets] = useState<AudioAsset[]>([]);
  const [audioClips, setAudioClips] = useState<AudioClip[]>([]);
  const [textClips, setTextClips] = useState<TextOverlayClip[]>([]);
  const [selectedClip, setSelectedClip] = useState<SelectedClipRef>(null);

  // Refs for high-frequency zero-React-overhead rendering pipeline
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const sourceImageRef = useRef<HTMLImageElement | null>(null);
  const sourceVideoRef = useRef<HTMLVideoElement | null>(null);
  const asciiCanvas2DRef = useRef<HTMLCanvasElement | null>(null);
  const asciiCanvasGLRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glRendererRef = useRef<WebGL2AsciiRenderer | null>(null);
  const workerClientRef = useRef<AsciiWorkerClient | null>(null);
  const audioPlayerRef = useRef<AudioClipPlayer | null>(null);
  const audioAssetsRef = useRef<AudioAsset[]>(audioAssets);
  const audioClipsRef = useRef<AudioClip[]>(audioClips);
  const textClipsRef = useRef<TextOverlayClip[]>(textClips);
  const videoAudioVolRef = useRef<number>(videoAudioVolume);
  const isMutedRef = useRef<boolean>(isMuted);
  const animationRef = useRef<AnimationSettings>(animation);
  const lastFrameRef = useRef<AsciiFrameData | null>(null);
  const currentMediaUrlRef = useRef<string | null>(null);
  const currentTimeRef = useRef<number>(0);
  const imagePlayRafRef = useRef<number>(0);

  const settingsRef = useRef<AsciiSettings>(settings);
  const qualityRef = useRef<QualityMode>(qualityMode);
  const backendPrefRef = useRef<RendererBackend>(rendererBackend);
  const mediaRef = useRef<LoadedMedia | null>(media);
  const viewModeRef = useRef<ViewMode>(viewMode);
  const isPlayingRef = useRef<boolean>(isPlaying);

  const charAspectRef = useRef<number>(DEFAULT_CHAR_ASPECT);
  const adaptiveScaleRef = useRef<number>(1.0);
  const emaFrameMsRef = useRef<number>(8);
  const fpsTimestampsRef = useRef<number[]>([]);
  const lastTelemetryPushRef = useRef<number>(0);
  const lastTimePushRef = useRef<number>(0);
  const frameBusyRef = useRef<boolean>(false);
  const pendingRenderRef = useRef<boolean>(false);
  const droppedFramesRef = useRef<number>(0);
  const imageLoadGenRef = useRef<number>(0);
  const dragDepthRef = useRef<number>(0);
  const autoPlayOnLoadRef = useRef<boolean>(false);

  // Stop any active animation preview loop
  const stopAnimationPreview = useCallback(() => {
    if (animPreviewRafRef.current) {
      cancelAnimationFrame(animPreviewRafRef.current);
      animPreviewRafRef.current = 0;
    }
    if (imagePlayRafRef.current) {
      cancelAnimationFrame(imagePlayRafRef.current);
      imagePlayRafRef.current = 0;
    }
  }, []);

  // Keep latest values synced into refs for external video/worker callbacks
  useEffect(() => {
    settingsRef.current = settings;
    qualityRef.current = qualityMode;
    backendPrefRef.current = rendererBackend;
    mediaRef.current = media;
    viewModeRef.current = viewMode;
    isPlayingRef.current = isPlaying;
    audioAssetsRef.current = audioAssets;
    audioClipsRef.current = audioClips;
    textClipsRef.current = textClips;
    videoAudioVolRef.current = videoAudioVolume;
    isMutedRef.current = isMuted;
    animationRef.current = animation;
  }, [
    settings,
    qualityMode,
    rendererBackend,
    media,
    viewMode,
    isPlaying,
    audioAssets,
    audioClips,
    textClips,
    videoAudioVolume,
    isMuted,
    animation,
  ]);

  // Hydrate capabilities, preferences, fonts, and worker on mount
  useEffect(() => {
    let active = true;
    const caps = detectBrowserCapabilities();
    const prefs = loadPreferences();
    let hasSaved = false;
    try {
      hasSaved = Boolean(window.localStorage.getItem("glyph-ascii-studio-prefs-v1"));
    } catch {
      hasSaved = false;
    }

    queueMicrotask(() => {
      if (!active) return;
      setCapabilities(caps);
      setSettings(prefs.lastSettings);
      setRendererBackend(prefs.rendererBackend);
      setShowPerfOverlay(prefs.showPerfOverlay);
      setQualityMode(isLowPowerDevice() && !hasSaved ? "performance" : prefs.qualityMode);
      setPrefsLoaded(true);
    });

    // Ensure monospace font metrics are accurately measured once webfonts finish loading
    charAspectRef.current = measureCharAspect(true);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready
        .then(() => {
          charAspectRef.current = measureCharAspect(true);
        })
        .catch(() => {});
    }

    sampleCanvasRef.current = document.createElement("canvas");
    workerClientRef.current = new AsciiWorkerClient();
    audioPlayerRef.current = new AudioClipPlayer();

    return () => {
      active = false;
      workerClientRef.current?.dispose();
      workerClientRef.current = null;
      audioPlayerRef.current?.dispose();
      audioPlayerRef.current = null;
      for (const asset of audioAssetsRef.current) {
        if (!asset.isExtractedFromVideo) {
          URL.revokeObjectURL(asset.objectUrl);
        }
      }
      glRendererRef.current?.dispose();
      glRendererRef.current = null;
      if (sampleCanvasRef.current) {
        sampleCanvasRef.current.width = 0;
        sampleCanvasRef.current.height = 0;
        sampleCanvasRef.current = null;
      }
      if (currentMediaUrlRef.current) {
        URL.revokeObjectURL(currentMediaUrlRef.current);
        currentMediaUrlRef.current = null;
      }
    };
  }, []);

  // Persist non-sensitive preferences
  useEffect(() => {
    if (!prefsLoaded) return;
    const t = window.setTimeout(() => {
      savePreferences({
        qualityMode,
        rendererBackend,
        showPerfOverlay,
        lastSettings: settings,
      });
    }, 250);
    return () => window.clearTimeout(t);
  }, [prefsLoaded, qualityMode, rendererBackend, showPerfOverlay, settings]);

  // Decide which renderer backend to actually use
  const resolveBackend = useCallback(
    (frame: AsciiFrameData): ActiveRendererBackend => {
      const pref = backendPrefRef.current;
      const glCanvas = asciiCanvasGLRef.current;

      if (pref === "canvas2d") return "canvas2d";
      if (!capabilities.webgl2 || !glCanvas) return "canvas2d";

      // In auto mode, WebGL2 shines for color, grayscale, and high-cell video playback
      const cellCount = frame.cols * frame.rows;
      const wantsGL =
        pref === "webgl2" ||
        mediaRef.current?.kind === "video" ||
        frame.colorMode !== "monochrome" ||
        cellCount > 10000;

      if (!wantsGL) return "canvas2d";

      if (!glRendererRef.current || glRendererRef.current.targetCanvas !== glCanvas) {
        glRendererRef.current?.dispose();
        glRendererRef.current = new WebGL2AsciiRenderer(glCanvas);
      }
      return glRendererRef.current.isAvailable ? "webgl2" : "canvas2d";
    },
    [capabilities.webgl2]
  );

  // Paints a processed AsciiFrameData onto the active display canvas
  const paintFrame = useCallback(
    (frame: AsciiFrameData): { backend: ActiveRendererBackend; renderMs: number } => {
      const charAspect = charAspectRef.current;
      const targetWidth = Math.max(640, Math.min(1600, frame.cols * 10));
      const cellW = targetWidth / frame.cols;
      const targetHeight = Math.max(120, Math.round((cellW / charAspect) * frame.rows));
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      const chosen = resolveBackend(frame);
      if (chosen === "webgl2" && glRendererRef.current?.isAvailable) {
        const renderMs = glRendererRef.current.render(
          frame,
          targetWidth,
          targetHeight,
          charAspect,
          Math.min(1.5, dpr)
        );
        return { backend: "webgl2", renderMs };
      }

      const canvas2d = asciiCanvas2DRef.current;
      if (!canvas2d) return { backend: "canvas2d", renderMs: 0 };
      const { renderMs } = renderAsciiToCanvas2D(canvas2d, frame, {
        targetWidth,
        targetHeight,
        charAspect,
        transparentBackground: false,
        devicePixelRatio: Math.min(1.5, dpr),
      });
      return { backend: "canvas2d", renderMs };
    },
    [resolveBackend]
  );

  // Computes virtual timeline duration for animated images (Intro + Hold + Outro)
  const getImageTimelineDuration = useCallback((anim: AnimationSettings) => {
    const introSec = anim.intro !== "none" ? anim.introDuration : 0;
    const outroSec = anim.outro !== "none" ? anim.outroDuration : 0;
    return Math.max(1.0, introSec + anim.holdDuration + outroSec);
  }, []);

  // Renders the exact animated image frame at a given timeline timestamp
  const renderImageFrameAtTime = useCallback(
    (timeSec: number) => {
      const base = lastFrameRef.current;
      if (!base) return;
      const anim = animationRef.current;
      const introSec = anim.intro !== "none" ? anim.introDuration : 0;
      const holdSec = anim.holdDuration;
      const outroSec = anim.outro !== "none" ? anim.outroDuration : 0;

      let frameToDraw: AsciiFrameData = base;
      if (timeSec < introSec && anim.intro !== "none") {
        const p = Math.min(1, timeSec / Math.max(0.05, introSec));
        frameToDraw = applyAsciiAnimation(base, anim.intro, p, timeSec);
      } else if (timeSec < introSec + holdSec) {
        frameToDraw = base;
      } else if (anim.outro !== "none") {
        const p = Math.min(1, (timeSec - introSec - holdSec) / Math.max(0.05, outroSec));
        frameToDraw = applyAsciiAnimation(base, anim.outro, 1 - p, timeSec);
      }
      paintFrame(frameToDraw);
    },
    [paintFrame]
  );

  // Keeps virtual image duration synced whenever animation settings change while an image is loaded
  useEffect(() => {
    if (!media || media.kind !== "image") return;
    const nextDur = getImageTimelineDuration(animation);
    queueMicrotask(() => {
      setDuration(nextDur);
      setSegmentEnd((prev) => (prev <= 0 || Math.abs(prev - duration) < 0.05 || prev > nextDur ? nextDur : prev));
      setCurrentTime((prev) => Math.min(prev, nextDur));
    });
  }, [media, animation, getImageTimelineDuration, duration]);

  // Smooth playback loop for animated images (plays Intro -> Hold -> Outro with synced audio clips)
  useEffect(() => {
    if (!media || media.kind !== "image" || !isPlaying) return;

    const totalDur = getImageTimelineDuration(animationRef.current);
    let lastTs = performance.now();
    let localTime = currentTimeRef.current >= totalDur - 0.05 ? 0 : currentTimeRef.current;
    currentTimeRef.current = localTime;
    fpsTimestampsRef.current = [];
    let cancelled = false;

    const tick = (now: number) => {
      if (cancelled) return;
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      localTime += dt * playbackRate;

      if (localTime >= totalDur) {
        localTime = totalDur;
        currentTimeRef.current = totalDur;
        renderImageFrameAtTime(totalDur);
        setCurrentTime(totalDur);
        audioPlayerRef.current?.pauseAll();
        setIsPlaying(false);
        imagePlayRafRef.current = 0;
        return;
      }

      currentTimeRef.current = localTime;
      renderImageFrameAtTime(localTime);
      audioPlayerRef.current?.sync(
        audioClipsRef.current,
        audioAssetsRef.current,
        localTime,
        true,
        playbackRate
      );

      // Update playhead & FPS readout throttled
      fpsTimestampsRef.current.push(now);
      const cutoff = now - 1000;
      while (fpsTimestampsRef.current.length > 0 && fpsTimestampsRef.current[0]! < cutoff) {
        fpsTimestampsRef.current.shift();
      }
      if (now - lastTimePushRef.current >= 70) {
        lastTimePushRef.current = now;
        setCurrentTime(localTime);
      }

      imagePlayRafRef.current = requestAnimationFrame(tick);
    };

    imagePlayRafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (imagePlayRafRef.current) {
        cancelAnimationFrame(imagePlayRafRef.current);
        imagePlayRafRef.current = 0;
      }
    };
  }, [media, isPlaying, playbackRate, getImageTimelineDuration, renderImageFrameAtTime]);

  // Plays live animation preview directly on canvas:
  // - "intro": plays ONLY the intro animation (0 -> 1)
  // - "outro": plays ONLY the outro animation (1 -> 0), then settles back to crisp ASCII
  // - "both": plays full Intro -> Hold -> Outro sequence
  const playAnimationPreview = useCallback(
    (onlyPhase: "intro" | "outro" | "both" = "both") => {
      const base = lastFrameRef.current;
      if (!base) return;
      stopAnimationPreview();

      const introId = onlyPhase === "outro" ? "none" : animation.intro;
      const outroId = onlyPhase === "intro" ? "none" : animation.outro;
      if (introId === "none" && outroId === "none") {
        paintFrame(base);
        return;
      }

      if (viewModeRef.current === "split") {
        setViewMode("ascii");
      }

      const introSec = introId !== "none" ? animation.introDuration : 0;
      const holdSec =
        onlyPhase === "both" && introId !== "none" && outroId !== "none"
          ? mediaRef.current?.kind === "image"
            ? animation.holdDuration
            : 0.8
          : 0;
      const outroSec = outroId !== "none" ? animation.outroDuration : 0;
      const totalSec = introSec + holdSec + outroSec;
      const t0 = performance.now();

      const tick = () => {
        const elapsedSec = (performance.now() - t0) / 1000;
        const curBase = lastFrameRef.current ?? base;
        if (elapsedSec >= totalSec) {
          paintFrame(curBase);
          animPreviewRafRef.current = 0;
          return;
        }

        if (elapsedSec < introSec && introId !== "none") {
          const p = Math.min(1, elapsedSec / Math.max(0.05, introSec));
          paintFrame(applyAsciiAnimation(curBase, introId, p, elapsedSec));
        } else if (elapsedSec < introSec + holdSec) {
          paintFrame(curBase);
        } else if (outroId !== "none") {
          const p = Math.min(1, (elapsedSec - introSec - holdSec) / Math.max(0.05, outroSec));
          paintFrame(applyAsciiAnimation(curBase, outroId, 1 - p, elapsedSec));
        }

        animPreviewRafRef.current = requestAnimationFrame(tick);
      };

      animPreviewRafRef.current = requestAnimationFrame(tick);
    },
    [animation, paintFrame, stopAnimationPreview]
  );

  const handleAnimationChange = useCallback(
    (patch: Partial<AnimationSettings>) => {
      const next = { ...animation, ...patch };
      setAnimation(next);
      // Switch out of split view so the full ASCII animation is visible
      if (hasActiveAnimation(next) && viewModeRef.current === "split") {
        setViewMode("ascii");
      }
    },
    [animation]
  );

  // Auto-preview ONLY the specific animation phase (intro OR outro) that the user just changed
  const prevAnimRef = useRef<{ intro: string; outro: string }>({
    intro: animation.intro,
    outro: animation.outro,
  });
  useEffect(() => {
    const prev = prevAnimRef.current;
    const introChanged = animation.intro !== prev.intro;
    const outroChanged = animation.outro !== prev.outro;
    prevAnimRef.current = { intro: animation.intro, outro: animation.outro };

    if (!introChanged && !outroChanged) return;
    if (!media || !lastFrameRef.current) return;

    // For live playing videos, the playback loop applies animations at exact timestamps
    if (media.kind === "video") {
      const vid = sourceVideoRef.current;
      if (vid && !vid.paused) return;
    }

    if (outroChanged && animation.outro !== "none") {
      playAnimationPreview("outro");
    } else if (introChanged && animation.intro !== "none") {
      playAnimationPreview("intro");
    } else {
      stopAnimationPreview();
      paintFrame(lastFrameRef.current);
    }

    return () => stopAnimationPreview();
  }, [animation.intro, animation.outro, media, playAnimationPreview, stopAnimationPreview, paintFrame]);

  const renderSourceFrameRef = useRef<(isVideoTick?: boolean) => Promise<void>>(async () => {});

  // Core frame sampling & conversion routine (shared by both Image and Video)
  const renderSourceFrame = useCallback(
    async (isVideoTick = false) => {
      const currentMedia = mediaRef.current;
      const sampleCanvas = sampleCanvasRef.current;
      const worker = workerClientRef.current;
      if (!currentMedia || !sampleCanvas || !worker) return;

      if (frameBusyRef.current) {
        if (isVideoTick) {
          droppedFramesRef.current += 1;
        } else {
          pendingRenderRef.current = true;
        }
        return;
      }

      const sourceEl =
        currentMedia.kind === "image" ? sourceImageRef.current : sourceVideoRef.current;
      if (!sourceEl) return;

      let srcW = 0;
      let srcH = 0;
      if (currentMedia.kind === "image") {
        const img = sourceEl as HTMLImageElement;
        if (!img.complete || img.naturalWidth === 0) return;
        srcW = img.naturalWidth;
        srcH = img.naturalHeight;
      } else {
        const vid = sourceEl as HTMLVideoElement;
        if (vid.readyState < 2 || vid.videoWidth === 0) return;
        srcW = vid.videoWidth;
        srcH = vid.videoHeight;
      }

      const curSettings = settingsRef.current;
      const curQuality = qualityRef.current;
      const charAspect = charAspectRef.current;
      const scale = currentMedia.kind === "video" ? adaptiveScaleRef.current : 1.0;

      const crop = computeCropRect(
        srcW,
        srcH,
        curSettings.zoom,
        curSettings.panX,
        curSettings.panY,
        curSettings.cropMode
      );

      const { cols, rows } = computeGridDimensions(
        crop.sw,
        crop.sh,
        curSettings,
        charAspect,
        curQuality,
        scale
      );

      if (sampleCanvas.width !== cols || sampleCanvas.height !== rows) {
        sampleCanvas.width = cols;
        sampleCanvas.height = rows;
      }

      const ctx = sampleCanvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      frameBusyRef.current = true;
      if (!isVideoTick) setIsProcessing(true);

      try {
        ctx.drawImage(sourceEl, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, cols, rows);
        const imageData = ctx.getImageData(0, 0, cols, rows);

        const frame = await worker.process(imageData.data, cols, rows, curSettings);
        if (!frame) return;

        lastFrameRef.current = frame;

        // Auto-start animated timeline playback once per newly loaded image
        if (currentMedia.kind === "image" && autoPlayOnLoadRef.current) {
          autoPlayOnLoadRef.current = false;
          currentTimeRef.current = 0;
          setCurrentTime(0);
          setIsPlaying(true);
        }

        // Apply inline timeline Intro/Outro animation directly on live video frames
        let frameToPaint = frame;
        if (currentMedia.kind === "video") {
          const vid = sourceVideoRef.current;
          if (vid && vid.duration > 0) {
            frameToPaint = applyTimelineAnimation(
              frame,
              animationRef.current,
              vid.currentTime,
              vid.duration
            );
          }
        }

        const { backend, renderMs } = paintFrame(frameToPaint);
        setActiveBackend((prev) => (prev === backend ? prev : backend));

        // Adaptive video quality scaling based on smoothed frame processing cost
        const totalMs = frame.processingMs + renderMs;
        if (currentMedia.kind === "video" && curQuality !== "high") {
          emaFrameMsRef.current = emaFrameMsRef.current * 0.8 + totalMs * 0.2;
          const budget = curQuality === "performance" ? 24 : 32;
          if (emaFrameMsRef.current > budget && adaptiveScaleRef.current > 0.55) {
            adaptiveScaleRef.current = Math.max(0.55, adaptiveScaleRef.current - 0.08);
          } else if (emaFrameMsRef.current < budget * 0.55 && adaptiveScaleRef.current < 1.0) {
            adaptiveScaleRef.current = Math.min(1.0, adaptiveScaleRef.current + 0.04);
          }
        } else {
          adaptiveScaleRef.current = 1.0;
        }

        // FPS tracking & throttled React telemetry update (~6 Hz max)
        const now = performance.now();
        if (isVideoTick) {
          fpsTimestampsRef.current.push(now);
          const cutoff = now - 1000;
          while (fpsTimestampsRef.current.length > 0 && fpsTimestampsRef.current[0]! < cutoff) {
            fpsTimestampsRef.current.shift();
          }
        }

        if (!isVideoTick || now - lastTelemetryPushRef.current >= 160) {
          lastTelemetryPushRef.current = now;
          setStats({
            fps: isVideoTick ? fpsTimestampsRef.current.length : 0,
            processMs: frame.processingMs,
            renderMs,
            cols: frame.cols,
            rows: frame.rows,
            backend,
            adaptiveScale: adaptiveScaleRef.current,
            droppedFrames: droppedFramesRef.current,
            usingWorker: worker.usingWorker,
          });
        }
      } catch (err) {
        if (!isVideoTick) {
          setError({
            id: String(Date.now()),
            title: "Rendering error",
            detail:
              err instanceof Error
                ? err.message
                : "Could not convert this frame. Try reducing output width.",
            severity: "error",
          });
        }
      } finally {
        frameBusyRef.current = false;
        if (!isVideoTick) setIsProcessing(false);

        if (pendingRenderRef.current) {
          pendingRenderRef.current = false;
          void renderSourceFrameRef.current(false);
        }
      }
    },
    [paintFrame]
  );

  useEffect(() => {
    renderSourceFrameRef.current = renderSourceFrame;
  }, [renderSourceFrame]);

  // Re-render current still frame whenever settings, quality, backend, viewMode, or media changes
  useEffect(() => {
    if (!media) return;
    if (media.kind === "image" || (media.kind === "video" && !isPlaying)) {
      const id = requestAnimationFrame(() => {
        void renderSourceFrame(false);
      });
      return () => cancelAnimationFrame(id);
    }
  }, [media, settings, qualityMode, rendererBackend, viewMode, isPlaying, renderSourceFrame]);

  // Synchronized video playback frame loop (requestVideoFrameCallback with rAF fallback)
  useEffect(() => {
    if (!media || media.kind !== "video") return;
    const video = sourceVideoRef.current;
    if (!video) return;

    let cancelled = false;
    let rafId = 0;
    let rvfcId = 0;
    const rvfcVideo = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };

    const scheduleNext = () => {
      if (cancelled || video.paused || video.ended || document.visibilityState === "hidden") {
        return;
      }
      if (typeof rvfcVideo.requestVideoFrameCallback === "function") {
        rvfcId = rvfcVideo.requestVideoFrameCallback(onFrame);
      } else {
        rafId = requestAnimationFrame(onFrame);
      }
    };

    const onFrame = () => {
      if (cancelled) return;
      const now = performance.now();
      if (now - lastTimePushRef.current >= 80) {
        lastTimePushRef.current = now;
        setCurrentTime(video.currentTime);
      }
      // Keep all timeline audio clips (uploaded music + extracted clips) synced independently of video mute
      audioPlayerRef.current?.sync(
        audioClipsRef.current,
        audioAssetsRef.current,
        video.currentTime,
        !video.paused && !video.ended,
        video.playbackRate
      );
      if (viewModeRef.current !== "original") {
        void renderSourceFrame(true);
      }
      scheduleNext();
    };

    let didInitMeta = false;
    const onLoadedData = () => {
      if (!didInitMeta && video.duration > 0) {
        didInitMeta = true;
        setDuration(video.duration || 0);
        setSegmentStart(0);
        setSegmentEnd(video.duration || 0);
        setCurrentTime(video.currentTime || 0);
        adaptiveScaleRef.current = 1.0;
        droppedFramesRef.current = 0;
      }
      if (video.readyState >= 2) {
        void renderSourceFrame(false);
        if (autoPlayOnLoadRef.current) {
          autoPlayOnLoadRef.current = false;
          video.play().catch(() => {
            // Autoplay with audio may be blocked by mobile browser policy; user can tap Play
          });
        }
      }
    };

    const onSeeked = () => {
      setCurrentTime(video.currentTime);
      void renderSourceFrame(false);
    };

    const onPlay = () => {
      setIsPlaying(true);
      fpsTimestampsRef.current = [];
      scheduleNext();
    };

    const onPause = () => {
      setIsPlaying(false);
      setCurrentTime(video.currentTime);
      audioPlayerRef.current?.pauseAll();
      if (rafId) cancelAnimationFrame(rafId);
      if (rvfcId && typeof rvfcVideo.cancelVideoFrameCallback === "function") {
        try {
          rvfcVideo.cancelVideoFrameCallback(rvfcId);
        } catch {
          // Ignore
        }
      }
    };

    const onEnded = () => {
      setIsPlaying(false);
      audioPlayerRef.current?.pauseAll();
      setCurrentTime(video.duration || 0);
    };

    const onVideoError = () => {
      setIsPlaying(false);
      setError({
        id: String(Date.now()),
        title: "Video decoding error",
        detail: "The browser could not continue decoding this video file.",
        severity: "error",
      });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && !video.paused && !video.ended) {
        scheduleNext();
      }
    };

    video.addEventListener("loadedmetadata", onLoadedData);
    video.addEventListener("loadeddata", onLoadedData);
    video.addEventListener("canplay", onLoadedData);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onEnded);
    video.addEventListener("error", onVideoError);
    document.addEventListener("visibilitychange", onVisibilityChange);

    if (video.readyState >= 2) {
      onLoadedData();
    }

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (rvfcId && typeof rvfcVideo.cancelVideoFrameCallback === "function") {
        try {
          rvfcVideo.cancelVideoFrameCallback(rvfcId);
        } catch {
          // Ignore
        }
      }
      video.removeEventListener("loadedmetadata", onLoadedData);
      video.removeEventListener("loadeddata", onLoadedData);
      video.removeEventListener("canplay", onLoadedData);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("error", onVideoError);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [media, renderSourceFrame]);

  // Video mute/volume affects ONLY the video element's own audio track (never uploaded music!)
  useEffect(() => {
    const video = sourceVideoRef.current;
    if (!video) return;
    video.muted = isMuted;
    video.volume = Math.max(0, Math.min(1, videoAudioVolume));
    video.playbackRate = playbackRate;
  }, [isMuted, videoAudioVolume, playbackRate, media]);

  // Keep timeline audio clips (uploaded music & extracted clips) synced independently of video mute
  useEffect(() => {
    audioPlayerRef.current?.sync(audioClips, audioAssets, currentTime, isPlaying, playbackRate);
  }, [audioClips, audioAssets, currentTime, isPlaying, playbackRate]);

  // Cleanup current media safely
  const releaseCurrentMedia = useCallback(() => {
    workerClientRef.current?.cancelPending();
    audioPlayerRef.current?.pauseAll();
    if (sourceVideoRef.current) {
      sourceVideoRef.current.pause();
    }
    if (currentMediaUrlRef.current) {
      URL.revokeObjectURL(currentMediaUrlRef.current);
      currentMediaUrlRef.current = null;
    }
    for (const asset of audioAssetsRef.current) {
      if (!asset.isExtractedFromVideo) {
        URL.revokeObjectURL(asset.objectUrl);
      }
    }
    setAudioAssets([]);
    setAudioClips([]);
    setTextClips([]);
    setSelectedClip(null);
    stopAnimationPreview();
    lastFrameRef.current = null;
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setSegmentStart(0);
    setSegmentEnd(0);
    setShowSegmentControls(false);
    setStats(EMPTY_STATS);
    adaptiveScaleRef.current = 1.0;
    droppedFramesRef.current = 0;

    // Clear canvases and dispose WebGL2 renderer (since PreviewStage unmounts canvas when media is null)
    glRendererRef.current?.dispose();
    glRendererRef.current = null;
    setActiveBackend("canvas2d");

    const c2d = asciiCanvas2DRef.current;
    if (c2d) {
      const ctx = c2d.getContext("2d");
      ctx?.clearRect(0, 0, c2d.width, c2d.height);
    }
    setMedia(null);
  }, [stopAnimationPreview]);

  // Load new local file
  const handleFile = useCallback(
    async (file: File) => {
      const gen = ++imageLoadGenRef.current;
      setError(null);
      setIsProcessing(true);

      try {
        const loaded = await loadLocalMediaFile(file);
        if (gen !== imageLoadGenRef.current) {
          URL.revokeObjectURL(loaded.objectUrl);
          return;
        }

        // Release old media resources cleanly
        releaseCurrentMedia();

        currentMediaUrlRef.current = loaded.objectUrl;
        setMode(loaded.kind);
        setMedia(loaded);
        if (loaded.kind === "video") {
          const isMobileViewport =
            typeof window !== "undefined" && window.innerWidth < 1024;
          if (isMobileViewport) {
            setViewMode("ascii");
            autoPlayOnLoadRef.current = true;
          } else {
            setViewMode("split");
            setSplitRevealKey((k) => k + 1);
            autoPlayOnLoadRef.current = true;
          }
          setDuration(loaded.duration ?? 0);
          setSegmentStart(0);
          setSegmentEnd(loaded.duration ?? 0);
        } else {
          autoPlayOnLoadRef.current = true;
          setViewMode("ascii");
          const imgDur = getImageTimelineDuration(animationRef.current);
          currentTimeRef.current = 0;
          setCurrentTime(0);
          setDuration(imgDur);
          setSegmentStart(0);
          setSegmentEnd(imgDur);
        }

        // Trigger initial frame conversion once element mounts
        if (loaded.kind === "image") {
          window.setTimeout(() => {
            if (gen === imageLoadGenRef.current && sourceImageRef.current?.complete) {
              void renderSourceFrame(false);
            }
          }, 40);
        }
      } catch (err) {
        if (gen !== imageLoadGenRef.current) return;
        setError({
          id: String(Date.now()),
          title: "Could not open file",
          detail:
            err instanceof Error
              ? err.message
              : "The file could not be read locally. Please try a different image or video.",
          severity: "error",
        });
      } finally {
        if (gen === imageLoadGenRef.current) setIsProcessing(false);
      }
    },
    [releaseCurrentMedia, renderSourceFrame, getImageTimelineDuration]
  );

  // Image onload hook via ref callback effect
  useEffect(() => {
    if (!media || media.kind !== "image") return;
    const img = sourceImageRef.current;
    if (!img) return;
    const onLoad = () => {
      void renderSourceFrame(false);
    };
    const onImgError = () => {
      setError({
        id: String(Date.now()),
        title: "Image decode failed",
        detail: "The browser could not decode this image file.",
        severity: "error",
      });
    };
    img.addEventListener("load", onLoad);
    img.addEventListener("error", onImgError);
    if (img.complete && img.naturalWidth > 0) {
      onLoad();
    }
    return () => {
      img.removeEventListener("load", onLoad);
      img.removeEventListener("error", onImgError);
    };
  }, [media, renderSourceFrame]);

  // Open a shared Text/Name ASCII design when this page was opened via ?t=<payload>
  useEffect(() => {
    const payload = getTextShareFromLocation();
    if (payload) {
      queueMicrotask(() => {
        setTextAsciiInitial(payload);
        setTextAsciiOpen(true);
      });
    }
  }, []);

  const openTextAsciiStudio = useCallback(() => {
    setTextAsciiInitial(null);
    setTextAsciiOpen(true);
  }, []);

  // Load a shared creation when this page was opened via /s/<id>
  const sharedLoadStartedRef = useRef(false);
  useEffect(() => {
    if (sharedLoadStartedRef.current) return;
    const shareId = getShareIdFromLocation();
    if (!shareId) return;
    sharedLoadStartedRef.current = true;
    let cancelled = false;
    void (async () => {
      try {
        const { meta, file } = await fetchSharedCreation(shareId);
        if (cancelled) return;
        if (meta.settings) {
          setSettings((prev) => ({ ...prev, ...meta.settings }));
        }
        if (meta.animation) {
          setAnimation((prev) => ({ ...prev, ...meta.animation }));
        }
        setSharedBanner({ id: shareId, name: meta.name || file.name });
        await handleFile(file);
      } catch (err) {
        if (cancelled) return;
        setError({
          id: String(Date.now()),
          title: "Shared link unavailable",
          detail:
            err instanceof Error
              ? err.message
              : "This share link could not be opened.",
          severity: "error",
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [handleFile]);

  const openFilePicker = useCallback(
    (acceptMode?: MediaKind) => {
      const input = fileInputRef.current;
      if (!input) return;
      const target = acceptMode ?? mode;
      input.accept =
        target === "video"
          ? "video/*,.mp4,.webm,.mov,.m4v,.ogv"
          : "image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif";
      input.value = "";
      input.click();
    },
    [mode]
  );

  const handleSettingsChange = useCallback((patch: Partial<AsciiSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    setActivePresetId(null);
  }, []);

  const handleApplyPreset = useCallback((presetId: string) => {
    const preset = STUDIO_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSettings((prev) => ({ ...prev, ...preset.settings }));
    setActivePresetId(preset.id);
  }, []);

  const handleResetAll = useCallback(() => {
    setSettings({ ...DEFAULT_SETTINGS });
    setActivePresetId("default");
  }, []);

  const handleResetFraming = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      zoom: 1.0,
      panX: 0,
      panY: 0,
      cropMode: "fit",
    }));
  }, []);

  const handleCopyText = useCallback(async () => {
    const frame = lastFrameRef.current;
    if (!frame) return;
    const ok = await copyFrameTextToClipboard(frame);
    if (ok) {
      setCopiedRecently(true);
      window.setTimeout(() => setCopiedRecently(false), 1800);
    } else {
      setError({
        id: String(Date.now()),
        title: "Clipboard unavailable",
        detail: "Your browser blocked clipboard access. Open Export → Plain Text to download a .txt file.",
        severity: "warning",
      });
    }
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (mediaRef.current?.kind === "image") {
      stopAnimationPreview();
      if (isPlayingRef.current) {
        audioPlayerRef.current?.pauseAll();
        setIsPlaying(false);
      } else {
        const totalDur = getImageTimelineDuration(animationRef.current);
        if (currentTimeRef.current >= totalDur - 0.05) {
          currentTimeRef.current = 0;
          setCurrentTime(0);
        }
        setIsPlaying(true);
      }
      return;
    }

    const video = sourceVideoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      if (video.ended) video.currentTime = 0;
      video.play().catch(() => {
        setError({
          id: String(Date.now()),
          title: "Playback blocked",
          detail: "Click Play again or mute the video to allow browser playback.",
          severity: "warning",
        });
      });
    } else {
      video.pause();
    }
  }, [getImageTimelineDuration, stopAnimationPreview]);

  const handleReplay = useCallback(() => {
    if (mediaRef.current?.kind === "image") {
      stopAnimationPreview();
      currentTimeRef.current = 0;
      setCurrentTime(0);
      renderImageFrameAtTime(0);
      setIsPlaying(true);
      return;
    }

    const video = sourceVideoRef.current;
    if (!video) return;
    video.currentTime = 0;
    video.play().catch(() => {});
  }, [renderImageFrameAtTime, stopAnimationPreview]);

  const handleSeek = useCallback((time: number) => {
    if (mediaRef.current?.kind === "image") {
      const totalDur = getImageTimelineDuration(animationRef.current);
      const clamped = Math.max(0, Math.min(totalDur, time));
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
      renderImageFrameAtTime(clamped);
      return;
    }

    const video = sourceVideoRef.current;
    if (!video) return;
    const clamped = Math.max(0, Math.min(video.duration || 0, time));
    video.currentTime = clamped;
    setCurrentTime(clamped);
  }, [getImageTimelineDuration, renderImageFrameAtTime]);

  const handleStepFrame = useCallback((deltaFrames: number) => {
    if (mediaRef.current?.kind === "image") {
      if (isPlayingRef.current) {
        audioPlayerRef.current?.pauseAll();
        setIsPlaying(false);
      }
      const totalDur = getImageTimelineDuration(animationRef.current);
      const stepSec = 1 / 30;
      const next = Math.max(0, Math.min(totalDur, currentTimeRef.current + deltaFrames * stepSec));
      currentTimeRef.current = next;
      setCurrentTime(next);
      renderImageFrameAtTime(next);
      return;
    }

    const video = sourceVideoRef.current;
    if (!video) return;
    if (!video.paused) video.pause();
    const stepSec = 1 / 30;
    const next = Math.max(0, Math.min(video.duration || 0, video.currentTime + deltaFrames * stepSec));
    video.currentTime = next;
    setCurrentTime(next);
  }, [getImageTimelineDuration, renderImageFrameAtTime]);

  // Audio & Timeline editing handlers (all 100% on-device)
  const openAudioPicker = useCallback(() => {
    const input = audioInputRef.current;
    if (!input) return;
    input.value = "";
    input.click();
  }, []);

  const handleAudioFile = useCallback(async (file: File) => {
    setError(null);
    try {
      const asset = await probeLocalAudioFile(file, false);
      setAudioAssets((prev) => [...prev, asset]);

      const clipDur =
        mediaRef.current?.kind === "video" && mediaRef.current.duration
          ? Math.min(asset.duration, mediaRef.current.duration)
          : asset.duration;
      const newClip: AudioClip = {
        id: createId("aud"),
        assetId: asset.id,
        label: asset.name,
        isFromVideo: false,
        startTime: 0,
        duration: Math.max(0.25, clipDur),
        sourceOffset: 0,
        sourceDuration: asset.duration,
        volume: 0.9,
        muted: false,
      };
      setAudioClips((prev) => [...prev, newClip]);
      setSelectedClip({ kind: "audio", id: newClip.id });
    } catch (err) {
      setError({
        id: String(Date.now()),
        title: "Could not load audio",
        detail: err instanceof Error ? err.message : "Unsupported or corrupt local audio file.",
        severity: "error",
      });
    }
  }, []);

  const handleExtractVideoAudio = useCallback(async () => {
    const cur = mediaRef.current;
    if (!cur || cur.kind !== "video" || !cur.duration) return;
    const exists = audioClipsRef.current.some((c) => c.isFromVideo);
    if (exists) return;

    let peaks = generateFallbackPeaks(96);
    // Decode waveform envelope safely for files <= 30 MB
    if (cur.sizeBytes <= 30 * 1024 * 1024) {
      try {
        const AudioCtxCtor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtxCtor) {
          const ctx = new AudioCtxCtor();
          try {
            const buf = await cur.file.arrayBuffer();
            const decoded = await ctx.decodeAudioData(buf.slice(0));
            const ch = decoded.getChannelData(0);
            const bars = 96;
            const block = Math.max(1, Math.floor(ch.length / bars));
            const raw: number[] = new Array(bars);
            let maxP = 0.01;
            for (let i = 0; i < bars; i++) {
              const s = i * block;
              const e = Math.min(ch.length, s + block);
              const step = Math.max(1, Math.floor((e - s) / 128));
              let m = 0;
              for (let j = s; j < e; j += step) {
                const v = Math.abs(ch[j] ?? 0);
                if (v > m) m = v;
              }
              raw[i] = m;
              if (m > maxP) maxP = m;
            }
            peaks = raw.map((v) => Math.max(0.08, Math.min(1, v / maxP)));
          } finally {
            ctx.close().catch(() => {});
          }
        }
      } catch {
        // Keep clean fallback waveform envelope
      }
    }

    const asset: AudioAsset = {
      id: createId("vid_aud_asset"),
      name: `${cur.name} (audio)`,
      mimeType: cur.mimeType,
      sizeBytes: cur.sizeBytes,
      objectUrl: cur.objectUrl,
      duration: cur.duration,
      isExtractedFromVideo: true,
      peaks,
    };
    const clip: AudioClip = {
      id: createId("vid_aud"),
      assetId: asset.id,
      label: "Video audio",
      isFromVideo: true,
      startTime: 0,
      duration: cur.duration,
      sourceOffset: 0,
      sourceDuration: cur.duration,
      volume: videoAudioVolRef.current,
      muted: false,
    };
    setAudioAssets((prev) => [...prev, asset]);
    setAudioClips((prev) => [...prev, clip]);
    setSelectedClip({ kind: "audio", id: clip.id });
    // Mute the video's original audio once extracted so it doesn't double-play
    setIsMuted(true);
    setViewMode("edit");
  }, []);

  const handleAddAssetToTimeline = useCallback((assetId: string) => {
    const asset = audioAssetsRef.current.find((a) => a.id === assetId);
    if (!asset) return;
    const maxD = duration || asset.duration;
    const start = Math.min(Math.max(0, maxD - 0.5), currentTime);
    const clipDur = Math.max(0.25, Math.min(asset.duration, maxD - start));
    const clip: AudioClip = {
      id: createId("aud"),
      assetId: asset.id,
      label: asset.name,
      isFromVideo: asset.isExtractedFromVideo,
      startTime: start,
      duration: clipDur,
      sourceOffset: 0,
      sourceDuration: asset.duration,
      volume: 0.9,
      muted: false,
    };
    setAudioClips((prev) => [...prev, clip]);
    setSelectedClip({ kind: "audio", id: clip.id });
  }, [currentTime, duration]);

  const handleRemoveAudioAsset = useCallback((assetId: string) => {
    setAudioAssets((prev) => {
      const target = prev.find((a) => a.id === assetId);
      if (target && !target.isExtractedFromVideo) {
        URL.revokeObjectURL(target.objectUrl);
      }
      return prev.filter((a) => a.id !== assetId);
    });
    setAudioClips((prev) => prev.filter((c) => c.assetId !== assetId));
    setSelectedClip((prev) => (prev?.kind === "audio" ? null : prev));
  }, []);

  const handleUpdateAudioClip = useCallback((id: string, patch: Partial<AudioClip>) => {
    setAudioClips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }, []);

  const handleDuplicateAudioClip = useCallback((id: string) => {
    const src = audioClipsRef.current.find((c) => c.id === id);
    if (!src) return;
    const maxD = duration || src.startTime + src.duration * 2;
    const nextStart = Math.min(Math.max(0, maxD - 0.3), src.startTime + src.duration);
    const copy: AudioClip = {
      ...src,
      id: createId("aud"),
      startTime: nextStart,
      duration: Math.max(0.25, Math.min(src.duration, maxD - nextStart)),
    };
    setAudioClips((prev) => [...prev, copy]);
    setSelectedClip({ kind: "audio", id: copy.id });
  }, [duration]);

  const handleSplitAudioClip = useCallback((id: string) => {
    const src = audioClipsRef.current.find((c) => c.id === id);
    if (!src) return;
    const res = splitAudioClip(src, currentTime);
    if (!res) {
      setError({
        id: String(Date.now()),
        title: "Cannot split clip",
        detail: "Move the playhead inside the selected clip before clicking Split.",
        severity: "info",
      });
      return;
    }
    setAudioClips((prev) => prev.flatMap((c) => (c.id === id ? res : [c])));
    setSelectedClip({ kind: "audio", id: res[1].id });
  }, [currentTime]);

  const handleDeleteAudioClip = useCallback((id: string) => {
    setAudioClips((prev) => prev.filter((c) => c.id !== id));
    setSelectedClip((prev) => (prev?.kind === "audio" && prev.id === id ? null : prev));
  }, []);

  const handleAddTextClip = useCallback(() => {
    const clip = createDefaultTextClip(currentTime, duration || 10);
    setTextClips((prev) => [...prev, clip]);
    setSelectedClip({ kind: "text", id: clip.id });
  }, [currentTime, duration]);

  const handleUpdateTextClip = useCallback((id: string, patch: Partial<TextOverlayClip>) => {
    setTextClips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }, []);

  const handleDuplicateTextClip = useCallback((id: string) => {
    const src = textClipsRef.current.find((c) => c.id === id);
    if (!src) return;
    const maxD = duration || src.startTime + src.duration * 2;
    const nextStart = Math.min(Math.max(0, maxD - 0.3), src.startTime + src.duration);
    const copy: TextOverlayClip = {
      ...src,
      id: createId("txt"),
      startTime: nextStart,
      duration: Math.max(0.25, Math.min(src.duration, maxD - nextStart)),
    };
    setTextClips((prev) => [...prev, copy]);
    setSelectedClip({ kind: "text", id: copy.id });
  }, [duration]);

  const handleSplitTextClip = useCallback((id: string) => {
    const src = textClipsRef.current.find((c) => c.id === id);
    if (!src) return;
    const rel = currentTime - src.startTime;
    if (rel < 0.15 || rel > src.duration - 0.15) {
      setError({
        id: String(Date.now()),
        title: "Cannot split text clip",
        detail: "Move the playhead inside the selected text clip before clicking Split.",
        severity: "info",
      });
      return;
    }
    const first: TextOverlayClip = { ...src, duration: rel };
    const second: TextOverlayClip = {
      ...src,
      id: createId("txt"),
      startTime: currentTime,
      duration: src.duration - rel,
    };
    setTextClips((prev) => prev.flatMap((c) => (c.id === id ? [first, second] : [c])));
    setSelectedClip({ kind: "text", id: second.id });
  }, [currentTime]);

  const handleDeleteTextClip = useCallback((id: string) => {
    setTextClips((prev) => prev.filter((c) => c.id !== id));
    setSelectedClip((prev) => (prev?.kind === "text" && prev.id === id ? null : prev));
  }, []);

  const openExportDialog = useCallback(() => {
    setExportFrameSnapshot(lastFrameRef.current);
    setExportSession((n) => n + 1);
    setExportOpen(true);
  }, []);

  // Keep ?export=true in URL while the Export modal is open and remove it when closed
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const url = new URL(window.location.href);
      if (exportOpen) {
        if (url.searchParams.get("export") !== "true") {
          url.searchParams.set("export", "true");
          window.history.replaceState(null, "", url.pathname + url.search + url.hash);
        }
      } else if (url.searchParams.has("export")) {
        url.searchParams.delete("export");
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore history errors in restricted sandboxes
    }
  }, [exportOpen]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        if (settingsOpen) setSettingsOpen(false);
        if (shareOpen) setShareOpen(false);
        if (textAsciiOpen) setTextAsciiOpen(false);
        return;
      }

      if (inInput || exportOpen || settingsOpen || shareOpen || textAsciiOpen) return;

      if (e.code === "Space" && mediaRef.current) {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key.toLowerCase() === "m" && mediaRef.current?.kind === "video") {
        setIsMuted((m) => !m);
      } else if (e.key.toLowerCase() === "o" && mediaRef.current) {
        setViewMode((v) => (v === "ascii" ? "original" : "ascii"));
      } else if (e.key.toLowerCase() === "e" && mediaRef.current) {
        openExportDialog();
      } else if (e.key.toLowerCase() === "s" && mediaRef.current) {
        setShareOpen(true);
      } else if (e.key.toLowerCase() === "t") {
        openTextAsciiStudio();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [exportOpen, settingsOpen, shareOpen, textAsciiOpen, handleTogglePlay, openExportDialog, openTextAsciiStudio]);

  // Global drag & drop listeners
  const onDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };
  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragOver(false);
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  return (
    <div
      className="min-h-dvh lg:h-dvh w-full flex flex-col bg-[#0b0b0c] text-[#ececef] lg:overflow-hidden"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {/* Hidden local file input */}
      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
        }}
      />

      {/* Hidden local audio input */}
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleAudioFile(file);
        }}
      />

      {/* Top Navigation */}
      <TopBar
        mode={mode}
        media={media}
        onModeChange={(nextMode) => {
          setMode(nextMode);
          if (media && media.kind !== nextMode) {
            // Do not destroy media accidentally; just guide user via picker or keep active mode
            releaseCurrentMedia();
          }
        }}
        onImportClick={openFilePicker}
        onRemoveMedia={releaseCurrentMedia}
        onOpenExport={openExportDialog}
        onOpenShare={() => setShareOpen(true)}
        onOpenTextAscii={openTextAsciiStudio}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Inline error / warning bar */}
      {error && (
        <div
          role="alert"
          className={`px-4 py-2 border-b flex items-center justify-between gap-3 text-[12px] shrink-0 ${
            error.severity === "error"
              ? "bg-[#1d1313] border-[#4d2828] text-[#e6b3b3]"
              : "bg-[#1e1a12] border-[#4d3f22] text-[#e4cf9c]"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            <span className="font-medium shrink-0">{error.title}:</span>
            <span className="truncate">{error.detail}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="h-6 w-6 flex items-center justify-center hover:bg-white/10 rounded-[2px] shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Shared creation banner (opened via /s/<id>) */}
      {sharedBanner && (
        <div
          role="status"
          className="px-4 py-2 border-b border-[#d48f38]/40 bg-[#1e1a12] flex items-center justify-between gap-3 text-[12px] shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0 text-[#e4cf9c]">
            <Link2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            <span className="truncate">
              Shared ASCII by <span className="font-mono font-medium">@Whosekirito</span>
              <span className="text-[#a68a5a]"> · {sharedBanner.name}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSharedBanner(null);
              sharedLoadStartedRef.current = false;
              releaseCurrentMedia();
              try {
                window.history.pushState(null, "", "/");
              } catch {
                // Ignore
              }
            }}
            className="h-6 px-2 flex items-center shrink-0 text-[11px] font-medium bg-[#d48f38] hover:bg-[#e4a14d] text-[#111113] rounded-[2px]"
          >
            Create your own
          </button>
        </div>
      )}

      {/* Workspace Body: Desktop 2-column split, Mobile single-column stack */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0 min-w-0">
        {/* Left/Top: Central preview + video timeline */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <PreviewStage
            mode={mode}
            media={media}
            viewMode={viewMode}
            settings={settings}
            showPerfOverlay={showPerfOverlay}
            stats={stats}
            isDragOver={isDragOver}
            isProcessing={isProcessing}
            copiedRecently={copiedRecently}
            splitRevealKey={splitRevealKey}
            currentTime={currentTime}
            textClips={textClips}
            selectedClip={selectedClip}
            showWatermark={true}
            asciiCanvas2DRef={asciiCanvas2DRef}
            asciiCanvasGLRef={asciiCanvasGLRef}
            sourceImageRef={sourceImageRef}
            sourceVideoRef={sourceVideoRef}
            onViewModeChange={setViewMode}
            onImportClick={openFilePicker}
            onCopyText={handleCopyText}
            onOpenTextAscii={openTextAsciiStudio}
            onPanChange={(panX, panY) => handleSettingsChange({ panX, panY })}
            onZoomChange={(zoom) => handleSettingsChange({ zoom })}
            onMoveSelectedText={(x, y) => {
              if (selectedClip?.kind === "text") {
                handleUpdateTextClip(selectedClip.id, { x, y });
              }
            }}
            activeCanvasIsGL={activeBackend === "webgl2"}
          />

          {media && viewMode === "edit" && (
            <EditTimeline
              videoName={media.name}
              currentTime={currentTime}
              duration={duration}
              isPlaying={isPlaying}
              isMuted={isMuted}
              playbackRate={playbackRate}
              audioAssets={audioAssets}
              audioClips={audioClips}
              textClips={textClips}
              selectedClip={selectedClip}
              hasExtractedVideoAudio={
                media.kind !== "video" || audioClips.some((c) => c.isFromVideo)
              }
              showWatermark={true}
              onTogglePlay={handleTogglePlay}
              onStepFrame={handleStepFrame}
              onSeek={handleSeek}
              onToggleMute={() => setIsMuted((m) => !m)}
              onToggleWatermark={() => setIncludeWatermark(true)}
              onPlaybackRateChange={setPlaybackRate}
              onSelectClip={setSelectedClip}
              onUploadAudioClick={openAudioPicker}
              onExtractVideoAudio={() => void handleExtractVideoAudio()}
              onAddTextClip={handleAddTextClip}
              onUpdateAudioClip={handleUpdateAudioClip}
              onDuplicateAudioClip={handleDuplicateAudioClip}
              onSplitAudioClip={handleSplitAudioClip}
              onDeleteAudioClip={handleDeleteAudioClip}
              onUpdateTextClip={handleUpdateTextClip}
              onDuplicateTextClip={handleDuplicateTextClip}
              onSplitTextClip={handleSplitTextClip}
              onDeleteTextClip={handleDeleteTextClip}
            />
          )}

          {media && viewMode !== "edit" && (
            <VideoTimeline
              currentTime={currentTime}
              duration={duration}
              isPlaying={isPlaying}
              isMuted={isMuted}
              playbackRate={playbackRate}
              segmentStart={segmentStart}
              segmentEnd={segmentEnd}
              showSegmentControls={showSegmentControls}
              showWatermark={true}
              onTogglePlay={handleTogglePlay}
              onReplay={handleReplay}
              onSeek={handleSeek}
              onStepFrame={handleStepFrame}
              onToggleMute={() => setIsMuted((m) => !m)}
              onToggleWatermark={() => setIncludeWatermark(true)}
              onPlaybackRateChange={setPlaybackRate}
              onSegmentChange={(s, e) => {
                setSegmentStart(s);
                setSegmentEnd(e);
              }}
              onToggleSegmentControls={() => setShowSegmentControls((v) => !v)}
            />
          )}
        </div>

        {/* Desktop Adjustment Sidebar (hidden until media is loaded) */}
        {media && (
          <div className="hidden lg:flex lg:min-h-0">
            <ControlPanel
              settings={settings}
              activePresetId={activePresetId}
              hasVideo={media.kind === "video"}
              videoAudioVolume={videoAudioVolume}
              videoAudioMuted={isMuted}
              animation={animation}
              onAnimationChange={handleAnimationChange}
              onPreviewAnimation={() => playAnimationPreview("both")}
              audioAssets={audioAssets}
              audioClips={audioClips}
              hasExtractedVideoAudio={audioClips.some((c) => c.isFromVideo)}
              onVideoAudioVolumeChange={setVideoAudioVolume}
              onToggleVideoAudioMute={() => setIsMuted((m) => !m)}
              onUploadAudioClick={openAudioPicker}
              onExtractVideoAudio={() => void handleExtractVideoAudio()}
              onAddAssetToTimeline={handleAddAssetToTimeline}
              onRemoveAudioAsset={handleRemoveAudioAsset}
              onClipVolumeChange={(id, volume) => handleUpdateAudioClip(id, { volume })}
              onClipMuteToggle={(id) => {
                const target = audioClips.find((c) => c.id === id);
                if (target) handleUpdateAudioClip(id, { muted: !target.muted });
              }}
              onChange={handleSettingsChange}
              onApplyPreset={handleApplyPreset}
              onResetAll={handleResetAll}
              onResetFraming={handleResetFraming}
            />
          </div>
        )}

        {/* Mobile Adjustment Tabs (hidden until media is loaded) */}
        {media && (
          <div className="lg:hidden w-full">
            <ControlPanel
              isMobile
              viewMode={viewMode}
              settings={settings}
              activePresetId={activePresetId}
              hasVideo={media.kind === "video"}
              videoAudioVolume={videoAudioVolume}
              videoAudioMuted={isMuted}
              animation={animation}
              onAnimationChange={handleAnimationChange}
              onPreviewAnimation={() => playAnimationPreview("both")}
              audioAssets={audioAssets}
              audioClips={audioClips}
              hasExtractedVideoAudio={audioClips.some((c) => c.isFromVideo)}
              onVideoAudioVolumeChange={setVideoAudioVolume}
              onToggleVideoAudioMute={() => setIsMuted((m) => !m)}
              onUploadAudioClick={openAudioPicker}
              onExtractVideoAudio={() => void handleExtractVideoAudio()}
              onAddAssetToTimeline={handleAddAssetToTimeline}
              onRemoveAudioAsset={handleRemoveAudioAsset}
              onClipVolumeChange={(id, volume) => handleUpdateAudioClip(id, { volume })}
              onClipMuteToggle={(id) => {
                const target = audioClips.find((c) => c.id === id);
                if (target) handleUpdateAudioClip(id, { muted: !target.muted });
              }}
              onChange={handleSettingsChange}
              onApplyPreset={handleApplyPreset}
              onResetAll={handleResetAll}
              onResetFraming={handleResetFraming}
            />
          </div>
        )}
      </main>

      {/* Subtle footer credit */}
      <footer
        className="w-full bg-[#0e0e10] border-t border-[#1e1e23] px-4 py-1.5 flex items-center justify-center shrink-0"
        style={{ paddingBottom: "calc(var(--safe-bottom) + 6px)" }}
      >
        <span
          className="inline-flex items-center gap-1.5 text-[11px] text-[#7a7a85] hover:text-[#ececef] transition-colors group"
        >
          <span>Created by</span>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-[#8e8e98] group-hover:text-[#d48f38] transition-colors shrink-0"
          >
            <path
              d="M9 22H15C20 22 22 20 22 15V9C22 4 20 2 15 2H9C4 2 2 4 2 9V15C2 20 4 22 9 22Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M12 15.5C13.933 15.5 15.5 13.933 15.5 12C15.5 10.067 13.933 8.5 12 8.5C10.067 8.5 8.5 10.067 8.5 12C8.5 13.933 10.067 15.5 12 15.5Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M17.6361 7H17.6477"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="font-mono text-[#a6a6b0] group-hover:text-[#ececef]">
            @Whosekirito
          </span>
        </span>
      </footer>

      {/* Export Dialog */}
      {exportOpen && (
        <ExportDialog
          key={exportSession}
          open={exportOpen}
          media={media}
          currentFrame={exportFrameSnapshot}
          settings={settings}
          qualityMode={qualityMode}
          capabilities={capabilities}
          segmentStart={segmentStart}
          segmentEnd={segmentEnd}
          videoAudioVolume={videoAudioVolume}
          videoAudioMuted={isMuted}
          includeWatermark={includeWatermark}
          animation={animation}
          audioClips={audioClips}
          audioAssets={audioAssets}
          textClips={textClips}
          onIncludeWatermarkChange={setIncludeWatermark}
          onClose={() => setExportOpen(false)}
        />
      )}

      {/* Text / Name ASCII Studio */}
      {textAsciiOpen && (
        <AsciiTextStudio
          open={textAsciiOpen}
          initial={textAsciiInitial}
          onClose={() => setTextAsciiOpen(false)}
        />
      )}

      {/* Share Link Dialog */}
      {shareOpen && (
        <ShareDialog
          open={shareOpen}
          media={media}
          settings={settings}
          animation={animation}
          onClose={() => setShareOpen(false)}
        />
      )}

      {/* Settings & Privacy Drawer */}
      <SettingsDrawer
        open={settingsOpen}
        qualityMode={qualityMode}
        rendererBackend={rendererBackend}
        activeBackend={activeBackend}
        showPerfOverlay={showPerfOverlay}
        capabilities={capabilities}
        onQualityModeChange={setQualityMode}
        onRendererBackendChange={setRendererBackend}
        onShowPerfOverlayChange={setShowPerfOverlay}
        onResetPreferences={() => {
          clearPreferences();
          setQualityMode(DEFAULT_PREFERENCES.qualityMode);
          setRendererBackend(DEFAULT_PREFERENCES.rendererBackend);
          setShowPerfOverlay(DEFAULT_PREFERENCES.showPerfOverlay);
          setSettings({ ...DEFAULT_SETTINGS });
          setActivePresetId("default");
        }}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
