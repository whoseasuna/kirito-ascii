"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Maximize2, Minimize2, Upload } from "lucide-react";
import { renderTextOverlaysOnCanvas } from "@/engine/textRenderer";
import type { SelectedClipRef, TextOverlayClip } from "@/engine/timelineTypes";
import AsciiHeroTitle from "./AsciiHeroTitle";
import type {
  AsciiSettings,
  LoadedMedia,
  MediaKind,
  PerformanceStats,
  ViewMode,
} from "@/engine/types";

interface PreviewStageProps {
  mode: MediaKind;
  media: LoadedMedia | null;
  viewMode: ViewMode;
  settings: AsciiSettings;
  showPerfOverlay: boolean;
  stats: PerformanceStats;
  isDragOver: boolean;
  isProcessing: boolean;
  copiedRecently: boolean;
  splitRevealKey: number;
  currentTime: number;
  textClips: TextOverlayClip[];
  selectedClip: SelectedClipRef;
  showWatermark: boolean;
  asciiCanvas2DRef: React.RefObject<HTMLCanvasElement | null>;
  asciiCanvasGLRef: React.RefObject<HTMLCanvasElement | null>;
  sourceImageRef: React.RefObject<HTMLImageElement | null>;
  sourceVideoRef: React.RefObject<HTMLVideoElement | null>;
  onViewModeChange: (mode: ViewMode) => void;
  onImportClick: (acceptMode?: MediaKind) => void;
  onCopyText: () => void;
  onOpenTextAscii?: () => void;
  onPanChange: (panX: number, panY: number) => void;
  onZoomChange: (zoom: number) => void;
  onMoveSelectedText?: (x: number, y: number) => void;
  activeCanvasIsGL: boolean;
}

export default function PreviewStage({
  mode,
  media,
  viewMode,
  settings,
  showPerfOverlay,
  stats,
  isDragOver,
  isProcessing,
  copiedRecently,
  splitRevealKey,
  currentTime,
  textClips,
  selectedClip,
  showWatermark,
  asciiCanvas2DRef,
  asciiCanvasGLRef,
  sourceImageRef,
  sourceVideoRef,
  onViewModeChange,
  onImportClick,
  onCopyText,
  onOpenTextAscii,
  onPanChange,
  onZoomChange,
  onMoveSelectedText,
  activeCanvasIsGL,
}: PreviewStageProps) {
  void showWatermark; // watermark is always on (@Whosekirito)
  const stageRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const frameBoxRef = useRef<HTMLDivElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [splitPos, setSplitPos] = useState(50);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [draggingText, setDraggingText] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const revealRafRef = useRef<number>(0);
  const panDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  }>({ active: false, startX: 0, startY: 0, origPanX: 0, origPanY: 0 });

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === stageRef.current);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Measure the actual available preview viewport so the frame box always preserves exact media ratio
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const measure = () => {
      const style = window.getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const w = Math.max(0, el.clientWidth - padX);
      const h = Math.max(0, el.clientHeight - padY);
      setViewportSize((prev) =>
        Math.abs(prev.w - w) < 0.5 && Math.abs(prev.h - h) < 0.5 ? prev : { w, h }
      );
    };

    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [media]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement === stageRef.current) {
        await document.exitFullscreen();
      } else if (stageRef.current?.requestFullscreen) {
        await stageRef.current.requestFullscreen();
      }
    } catch {
      // Fullscreen may be restricted on some mobile browsers
    }
  }, []);

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const rect = frameBoxRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPos(Math.min(98, Math.max(2, pct)));
  }, []);

  // Attach non-passive wheel listener so e.preventDefault() works without console warnings
  const zoomRef = useRef(settings.zoom);
  const hasMediaRef = useRef(Boolean(media));
  const onZoomChangeRef = useRef(onZoomChange);
  useEffect(() => {
    zoomRef.current = settings.zoom;
    hasMediaRef.current = Boolean(media);
    onZoomChangeRef.current = onZoomChange;
  }, [settings.zoom, media, onZoomChange]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!hasMediaRef.current || (!e.ctrlKey && !e.metaKey)) return;
      e.preventDefault();
      const delta = -e.deltaY * 0.0025;
      const next = Math.min(4, Math.max(1, Number((zoomRef.current + delta).toFixed(2))));
      onZoomChangeRef.current(next);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Smooth left-to-right split reveal animation whenever a new video is loaded
  useEffect(() => {
    if (splitRevealKey <= 0) return;
    if (revealRafRef.current) cancelAnimationFrame(revealRafRef.current);

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      queueMicrotask(() => setSplitPos(50));
      return;
    }

    const startTime = performance.now();
    const durationMs = 1400;
    const from = 2;
    const to = 52;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      // Smooth cubic ease-out glide
      const eased = 1 - Math.pow(1 - t, 3);
      setSplitPos(from + (to - from) * eased);
      if (t < 1) {
        revealRafRef.current = requestAnimationFrame(tick);
      } else {
        revealRafRef.current = 0;
      }
    };

    revealRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (revealRafRef.current) {
        cancelAnimationFrame(revealRafRef.current);
        revealRafRef.current = 0;
      }
    };
  }, [splitRevealKey]);

  // Draw active text overlays on top of ASCII preview when in Edit, ASCII, or Split mode (images & videos)
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || !media) return;
    const box = frameBoxRef.current?.getBoundingClientRect();
    const w = Math.max(1, Math.round(box?.width ?? 640));
    const h = Math.max(1, Math.round(box?.height ?? 360));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);

    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, pw, ph);

    if (viewMode === "original" || textClips.length === 0) return;
    renderTextOverlaysOnCanvas(
      ctx,
      pw,
      ph,
      textClips,
      currentTime,
      viewMode === "edit" && selectedClip?.kind === "text" ? selectedClip.id : null
    );
  }, [media, viewMode, textClips, currentTime, selectedClip, viewportSize]);

  const handlePanPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!media || viewMode === "split") return;
    if ((e.target as HTMLElement).closest("button")) return;

    // Allow dragging selected text overlay directly inside the preview frame in Edit mode
    if (viewMode === "edit" && selectedClip?.kind === "text" && onMoveSelectedText) {
      const rect = frameBoxRef.current?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDraggingText(true);
        const nx = Math.min(95, Math.max(5, ((e.clientX - rect.left) / rect.width) * 100));
        const ny = Math.min(95, Math.max(5, ((e.clientY - rect.top) / rect.height) * 100));
        onMoveSelectedText(nx, ny);
        return;
      }
    }

    if (settings.zoom <= 1.01) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    panDragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: settings.panX,
      origPanY: settings.panY,
    };
  };

  const handlePanPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingText && onMoveSelectedText) {
      const rect = frameBoxRef.current?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        const nx = Math.min(95, Math.max(5, ((e.clientX - rect.left) / rect.width) * 100));
        const ny = Math.min(95, Math.max(5, ((e.clientY - rect.top) / rect.height) * 100));
        onMoveSelectedText(nx, ny);
      }
      return;
    }
    if (!panDragRef.current.active) return;
    const rect = frameBoxRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const dx = (e.clientX - panDragRef.current.startX) / rect.width;
    const dy = (e.clientY - panDragRef.current.startY) / rect.height;
    const sensitivity = 2.0 / Math.max(1, settings.zoom - 0.3);
    const nextX = Math.min(1, Math.max(-1, panDragRef.current.origPanX - dx * sensitivity));
    const nextY = Math.min(1, Math.max(-1, panDragRef.current.origPanY - dy * sensitivity));
    onPanChange(nextX, nextY);
  };

  const handlePanPointerUp = () => {
    setDraggingText(false);
    panDragRef.current.active = false;
  };

  // Compute exact fitted box dimensions strictly preserving source aspect ratio (never stretching)
  const fittedStyle: React.CSSProperties = (() => {
    if (!media) return { aspectRatio: "16 / 10" };
    const mediaRatio = Math.max(1, media.width) / Math.max(1, media.height);
    if (viewportSize.w > 0 && viewportSize.h > 0) {
      const containerRatio = viewportSize.w / viewportSize.h;
      let fitW: number;
      let fitH: number;
      if (containerRatio > mediaRatio) {
        fitH = viewportSize.h;
        fitW = fitH * mediaRatio;
      } else {
        fitW = viewportSize.w;
        fitH = fitW / mediaRatio;
      }
      return {
        width: `${Math.max(1, Math.floor(fitW))}px`,
        height: `${Math.max(1, Math.floor(fitH))}px`,
        backgroundColor: settings.backgroundColor,
      };
    }
    // Safe fallback before first ResizeObserver measurement (CSS-only, never overrides ratio)
    return {
      aspectRatio: `${media.width} / ${media.height}`,
      maxWidth: "100%",
      maxHeight: isFullscreen ? "calc(100vh - 56px)" : "min(68vh, 100%)",
      backgroundColor: settings.backgroundColor,
    };
  })();

  return (
    <div
      ref={stageRef}
      className={`relative min-w-0 min-h-[260px] flex flex-col bg-[#0b0b0c] overflow-hidden ${
        media ? "h-[54dvh] sm:h-[60dvh] lg:h-auto lg:flex-1" : "flex-1"
      }`}
    >
      {/* Drag-over feedback overlay */}
      {isDragOver && (
        <div className="absolute inset-0 z-30 bg-[#0b0b0c]/88 border border-dashed border-[#d48f38] m-3 flex items-center justify-center pointer-events-none">
          <div className="text-center px-6">
            <p className="font-mono text-[12px] tracking-[0.12em] uppercase text-[#d48f38]">
              Drop to open locally
            </p>
            <p className="mt-1.5 text-[12px] text-[#9c9ca6]">
              JPG, PNG, WebP, MP4, WebM — processed entirely on your device
            </p>
          </div>
        </div>
      )}

      {/* Main viewport canvas area */}
      <div
        ref={viewportRef}
        className="relative flex-1 min-h-0 flex items-center justify-center p-2.5 sm:p-5 overflow-hidden studio-draft-grid"
      >
        {!media ? (
          /* Open, borderless editorial workspace with animated CMF hero title */
          <div className="w-full max-w-[780px] px-5 py-8 text-center">
            <AsciiHeroTitle />
            <p className="mt-1 font-[family-name:var(--font-doto)] text-[12px] sm:text-[13px] font-medium tracking-[0.03em] leading-relaxed text-[#7c7c88] max-w-[460px] mx-auto">
              Drag and drop anywhere on screen, or choose a file from your device. Processing stays
              entirely local.
            </p>

            <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onImportClick("image")}
                className={`h-10 px-5 font-[family-name:var(--font-doto)] text-[14px] font-semibold tracking-[0.05em] uppercase rounded-[2px] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#ececef] ${
                  mode === "image"
                    ? "bg-[#d48f38] hover:bg-[#e4a14d] text-[#111113]"
                    : "bg-[#19191d] hover:bg-[#232329] text-[#d6d6dc] border border-[#2c2c33]"
                }`}
              >
                Select image
              </button>
              <button
                type="button"
                onClick={() => onImportClick("video")}
                className={`h-10 px-5 font-[family-name:var(--font-doto)] text-[14px] font-semibold tracking-[0.05em] uppercase rounded-[2px] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#ececef] ${
                  mode === "video"
                    ? "bg-[#d48f38] hover:bg-[#e4a14d] text-[#111113]"
                    : "bg-[#19191d] hover:bg-[#232329] text-[#d6d6dc] border border-[#2c2c33]"
                }`}
              >
                Select video
              </button>
              {onOpenTextAscii && (
                <button
                  type="button"
                  onClick={onOpenTextAscii}
                  className="h-10 px-5 font-[family-name:var(--font-doto)] text-[14px] font-semibold tracking-[0.05em] uppercase rounded-[2px] transition-colors bg-[#19191d] hover:bg-[#232329] text-[#d6d6dc] border border-[#2c2c33] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#ececef]"
                >
                  Text / Name ASCII
                </button>
              )}
            </div>

            <p className="mt-4 font-mono text-[11px] text-[#767682]">
              After styling, tap <span className="text-[#d48f38]">Share link</span> — anyone can
              open your creation, no download needed.
            </p>

            <div className="mt-8 pt-5 border-t border-[#1e1e23] flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 font-[family-name:var(--font-doto)] text-[12px] font-medium tracking-[0.06em] uppercase text-[#767682]">
              <span>JPG · PNG · WebP · MP4 · WebM</span>
              <span>On-Device Editing</span>
              <span>Shareable Links</span>
              <span>No Account</span>
            </div>

            <p className="mt-4 font-mono text-[10px] text-[#4a4a54]">
              KiritoASCII · Made by <span className="text-[#8e8e98]">@Whosekirito</span>
            </p>
          </div>
        ) : (
          /* Active media preview box strictly retaining source aspect ratio */
          <div
            ref={frameBoxRef}
            onPointerDown={handlePanPointerDown}
            onPointerMove={handlePanPointerMove}
            onPointerUp={handlePanPointerUp}
            onPointerCancel={handlePanPointerUp}
            className={`relative shrink-0 flex items-center justify-center select-none overflow-hidden border border-[#222227] ${
              settings.zoom > 1.01 && viewMode !== "split" ? "cursor-grab active:cursor-grabbing" : ""
            }`}
            style={fittedStyle}
          >
            {/* Hidden or visible original media source element */}
            {media.kind === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                ref={sourceImageRef}
                src={media.objectUrl}
                alt={media.name}
                draggable={false}
                className={`absolute inset-0 w-full h-full object-contain pointer-events-none ${
                  viewMode === "ascii" ? "opacity-0" : "opacity-100"
                }`}
                style={{
                  transform:
                    viewMode !== "ascii" && settings.zoom > 1.001
                      ? `scale(${settings.zoom}) translate(${-settings.panX * 50 * (1 - 1 / settings.zoom)}%, ${-settings.panY * 50 * (1 - 1 / settings.zoom)}%)`
                      : undefined,
                }}
              />
            ) : (
              <video
                ref={sourceVideoRef}
                src={media.objectUrl}
                playsInline
                preload="auto"
                className={`absolute inset-0 w-full h-full object-contain pointer-events-none ${
                  viewMode === "ascii" ? "opacity-0" : "opacity-100"
                }`}
                style={{
                  transform:
                    viewMode !== "ascii" && settings.zoom > 1.001
                      ? `scale(${settings.zoom}) translate(${-settings.panX * 50 * (1 - 1 / settings.zoom)}%, ${-settings.panY * 50 * (1 - 1 / settings.zoom)}%)`
                      : undefined,
                }}
              />
            )}

            {/* ASCII Render layer (Canvas 2D + WebGL2; reveals LEFT-TO-RIGHT in Split mode) */}
            <div
              className={`absolute inset-0 flex items-center justify-center pointer-events-none ${
                viewMode === "original" ? "opacity-0" : "opacity-100"
              }`}
              style={
                viewMode === "split"
                  ? { clipPath: `inset(0 ${100 - splitPos}% 0 0)` }
                  : undefined
              }
            >
              <canvas
                ref={asciiCanvas2DRef}
                className={`max-w-full max-h-full w-auto h-auto ${activeCanvasIsGL ? "hidden" : "block"}`}
              />
              <canvas
                ref={asciiCanvasGLRef}
                className={`max-w-full max-h-full w-auto h-auto ${activeCanvasIsGL ? "block" : "hidden"}`}
              />
            </div>

            {/* Live Text Overlay Layer (composited on images and videos) */}
            <canvas
              ref={overlayCanvasRef}
              className="absolute inset-0 w-full h-full pointer-events-none z-10"
            />

            {/* Movable Split Comparison Divider */}
            {viewMode === "split" && (
              <div
                role="slider"
                tabIndex={0}
                aria-label="Comparison split boundary"
                aria-valuemin={2}
                aria-valuemax={98}
                aria-valuenow={Math.round(splitPos)}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (revealRafRef.current) {
                    cancelAnimationFrame(revealRafRef.current);
                    revealRafRef.current = 0;
                  }
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDraggingSplit(true);
                  updateSplitFromClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (!draggingSplit) return;
                  updateSplitFromClientX(e.clientX);
                }}
                onPointerUp={() => setDraggingSplit(false)}
                onPointerCancel={() => setDraggingSplit(false)}
                onKeyDown={(e) => {
                  if (revealRafRef.current) {
                    cancelAnimationFrame(revealRafRef.current);
                    revealRafRef.current = 0;
                  }
                  if (e.key === "ArrowLeft") setSplitPos((p) => Math.max(2, p - 2));
                  if (e.key === "ArrowRight") setSplitPos((p) => Math.min(98, p + 2));
                }}
                className="absolute top-0 bottom-0 z-20 w-8 -ml-4 cursor-ew-resize touch-none flex items-center justify-center focus-visible:outline-none"
                style={{ left: `${splitPos}%` }}
              >
                <div className="w-px h-full bg-[#d48f38]" />
                <div className="absolute top-1/2 -translate-y-1/2 w-5 h-8 bg-[#121214] border border-[#d48f38] rounded-[2px] flex items-center justify-center gap-0.5">
                  <span className="w-px h-3 bg-[#d48f38]" />
                  <span className="w-px h-3 bg-[#d48f38]" />
                </div>
              </div>
            )}

            {/* Always-on bottom-right watermark — KiritoASCII by @Whosekirito */}
            {(
              <div
                aria-hidden="true"
                className="absolute bottom-1 right-1 z-10 px-1.5 py-0.5 bg-[#0b0b0c]/30 flex items-center gap-1 text-[#ececef]/55 pointer-events-none select-none"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="10"
                  height="10"
                  viewBox="0 0 24 24"
                  fill="none"
                  className="shrink-0"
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
                <span className="font-mono text-[8.5px] tracking-[0.02em] leading-none">
                  @Whosekirito
                </span>
              </div>
            )}

            {/* Subtle processing indicator */}
            {isProcessing && (
              <div className="absolute bottom-2 left-2 z-10 px-2 py-0.5 font-mono text-[10px] bg-[#0b0b0c]/85 text-[#d48f38] border border-[#2c2c33]">
                Processing…
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom workspace telemetry & preview mode bar */}
      <div className="h-10 px-3 sm:px-4 bg-[#101012] border-t border-[#232328] flex items-center justify-between gap-2 shrink-0 min-w-0">
        {/* View mode underline tabs */}
        <div className="flex items-center h-10 gap-0.5 sm:gap-1">
          {(
            [
              { id: "ascii", label: "ASCII" },
              { id: "original", label: "Original" },
              { id: "split", label: "Split" },
              { id: "edit", label: "Edit" },
            ] as Array<{ id: ViewMode; label: string }>
          ).map((tab) => {
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={!media}
                onClick={() => onViewModeChange(tab.id)}
                className={`relative h-10 px-2.5 text-[11px] tracking-[0.03em] transition-colors disabled:opacity-40 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d48f38] ${
                  active ? "text-[#ececef]" : "text-[#7a7a85] hover:text-[#c6c6ce]"
                }`}
              >
                {tab.label}
                {active && (
                  <span
                    className="absolute left-2 right-2 bottom-0 h-[2px] bg-[#d48f38]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Center telemetry */}
        {media && showPerfOverlay && (
          <div className="hidden sm:flex items-center gap-3 font-mono text-[10px] tabular-nums text-[#7a7a85] min-w-0">
            <span>
              {stats.cols}×{stats.rows}
            </span>
            <span className="text-[#34343b]">|</span>
            <span>{stats.backend === "webgl2" ? "WebGL2" : "Canvas2D"}</span>
            {stats.usingWorker && (
              <>
                <span className="text-[#34343b]">|</span>
                <span>Worker</span>
              </>
            )}
            <span className="text-[#34343b]">|</span>
            <span>{(stats.processMs + stats.renderMs).toFixed(1)} ms</span>
            {stats.fps > 0 && (
              <>
                <span className="text-[#34343b]">|</span>
                <span>{Math.round(stats.fps)} fps</span>
              </>
            )}
            {stats.adaptiveScale < 0.99 && (
              <>
                <span className="text-[#34343b]">|</span>
                <span className="text-[#d48f38]">
                  Scale {Math.round(stats.adaptiveScale * 100)}%
                </span>
              </>
            )}
          </div>
        )}

        {/* Right quick utilities */}
        <div className="flex items-center gap-1 shrink-0">
          {media && (
            <button
              type="button"
              onClick={onCopyText}
              className="h-7 px-2 flex items-center gap-1.5 text-[11px] text-[#9c9ca6] hover:text-[#ececef] hover:bg-[#1c1c21] rounded-[2px] transition-colors"
              title="Copy actual ASCII text to clipboard"
            >
              {copiedRecently ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#5ea372]" strokeWidth={2} />
                  <span className="hidden sm:inline text-[#5ea372]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span className="hidden sm:inline">Copy text</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="h-7 w-7 flex items-center justify-center text-[#9c9ca6] hover:text-[#ececef] hover:bg-[#1c1c21] rounded-[2px] transition-colors"
            aria-label={isFullscreen ? "Exit fullscreen preview" : "Enter fullscreen preview"}
            title={isFullscreen ? "Exit fullscreen" : "Fullscreen preview"}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
