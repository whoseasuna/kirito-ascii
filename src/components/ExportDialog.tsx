"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, Copy, Download, FileText, Film, Image as ImageIcon, X } from "lucide-react";
import { type AnimationSettings } from "@/engine/asciiAnimations";
import { checkVideoFormatExportable, type FormatCheckResult } from "@/engine/capabilities";
import { frameToPlainText } from "@/engine/asciiCore";
import {
  copyFrameTextToClipboard,
  exportAnimatedImageAsVideoLocally,
  exportAsciiVideoLocally,
  exportFrameAsPng,
  exportFrameAsTxt,
  triggerBlobDownload,
} from "@/engine/exportEngine";
import { formatBytes, formatTimecode } from "@/engine/mediaLoader";
import { measureCharAspect } from "@/engine/renderer";
import type { AudioAsset, AudioClip, TextOverlayClip } from "@/engine/timelineTypes";
import type {
  AsciiFrameData,
  AsciiSettings,
  BrowserCapabilities,
  ExportProgress,
  LoadedMedia,
  QualityMode,
} from "@/engine/types";

interface ExportDialogProps {
  open: boolean;
  media: LoadedMedia | null;
  currentFrame: AsciiFrameData | null;
  settings: AsciiSettings;
  qualityMode: QualityMode;
  capabilities: BrowserCapabilities;
  segmentStart: number;
  segmentEnd: number;
  videoAudioVolume: number;
  videoAudioMuted: boolean;
  includeWatermark: boolean;
  animation: AnimationSettings;
  audioClips: AudioClip[];
  audioAssets: AudioAsset[];
  textClips: TextOverlayClip[];
  onIncludeWatermarkChange: (include: boolean) => void;
  onClose: () => void;
}

type ExportTab = "png" | "txt" | "video";

export default function ExportDialog({
  open,
  media,
  currentFrame,
  settings,
  qualityMode,
  capabilities,
  segmentStart,
  segmentEnd,
  videoAudioVolume,
  videoAudioMuted,
  includeWatermark: _includeWatermark,
  animation,
  audioClips,
  audioAssets,
  textClips,
  onIncludeWatermarkChange,
  onClose,
}: ExportDialogProps) {
  void _includeWatermark;
  void onIncludeWatermarkChange;
  const canExportVideo = true;
  const [tab, setTab] = useState<ExportTab>("video");

  // Image PNG options
  const [pngScale, setPngScale] = useState<1 | 2 | 4>(2);
  const [transparentBg, setTransparentBg] = useState(false);
  const [pngBusy, setPngBusy] = useState(false);

  // Copy/TXT status
  const [copied, setCopied] = useState(false);
  const [lastMessage, setLastMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Video export options
  const [selectedFormatId, setSelectedFormatId] = useState<string>(
    () => capabilities.preferredVideoFormatId ?? ""
  );
  const [resolutionPreset, setResolutionPreset] = useState<"source" | "720p" | "1080p" | "480p">(
    "720p"
  );
  const [exportFps, setExportFps] = useState<number>(30);
  const [useSegment, setUseSegment] = useState(false);
  const [preserveAudio, setPreserveAudio] = useState(true);

  const introDur = animation.intro !== "none" ? animation.introDuration : 0;
  const outroDur = animation.outro !== "none" ? animation.outroDuration : 0;
  const animTotalDur = introDur + outroDur;
  const minImageVideoDuration = Math.max(5, Math.ceil(animTotalDur * 10) / 10);
  const [imageVideoDurationInput, setImageVideoDurationInput] = useState<string>(() =>
    String(Math.max(minImageVideoDuration, Math.round((animTotalDur + animation.holdDuration) * 10) / 10))
  );
  const parsedImageVideoDuration = Number(imageVideoDurationInput);
  const isImageDurationValid =
    media?.kind !== "image" ||
    (Number.isFinite(parsedImageVideoDuration) &&
      parsedImageVideoDuration >= minImageVideoDuration &&
      parsedImageVideoDuration <= 300);

  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [resultBlob, setResultBlob] = useState<{
    blob: Blob;
    filename: string;
    hasAudio: boolean;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !abortRef.current) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      abortRef.current?.abort();
    };
  }, [onClose]);

  const selectedFormat = useMemo(
    () =>
      capabilities.supportedVideoFormats.find((f) => f.id === selectedFormatId) ??
      capabilities.supportedVideoFormats[0] ??
      null,
    [capabilities.supportedVideoFormats, selectedFormatId]
  );

  const hasUploadedAudio = audioClips.some((c) => !c.isFromVideo && !c.muted && c.volume > 0);
  const effectivePreserveAudio =
    media?.kind === "video" ? preserveAudio : hasUploadedAudio && preserveAudio;

  // Run real pre-flight format verification whenever the selected format or audio toggle changes
  const formatCheck: FormatCheckResult = useMemo(
    () => checkVideoFormatExportable(selectedFormat, effectivePreserveAudio),
    [selectedFormat, effectivePreserveAudio]
  );

  const previewText = useMemo(() => {
    if (!open || tab !== "txt" || !currentFrame) return "";
    const full = frameToPlainText(currentFrame);
    const lines = full.split("\n");
    return lines.slice(0, 12).join("\n");
  }, [open, tab, currentFrame]);

  const targetVideoDims = useMemo(() => {
    if (!media) return { width: 1280, height: 720 };
    const ratio = media.width / Math.max(1, media.height);
    if (resolutionPreset === "source") {
      return {
        width: Math.min(1920, Math.round(media.width / 2) * 2),
        height: Math.min(1920, Math.round(media.height / 2) * 2),
      };
    }
    const maxEdge =
      resolutionPreset === "1080p" ? 1920 : resolutionPreset === "720p" ? 1280 : 854;
    if (ratio >= 1) {
      const w = maxEdge;
      const h = Math.round(w / ratio / 2) * 2;
      return { width: w, height: Math.max(240, h) };
    } else {
      const h = maxEdge;
      const w = Math.round((h * ratio) / 2) * 2;
      return { width: Math.max(240, w), height: h };
    }
  }, [media, resolutionPreset]);

  const estimatedPngDims = useMemo(() => {
    if (!currentFrame) return { w: 0, h: 0 };
    const charAspect = measureCharAspect();
    const w = Math.min(8192, Math.round(currentFrame.cols * 10 * pngScale));
    const cellW = w / currentFrame.cols;
    const h = Math.min(8192, Math.round((cellW / charAspect) * currentFrame.rows));
    return { w, h };
  }, [currentFrame, pngScale]);

  if (!open || !media) return null;

  const isExporting =
    exportProgress?.stage === "preparing" ||
    exportProgress?.stage === "encoding" ||
    exportProgress?.stage === "finalizing";

  const handleExportPng = async () => {
    if (!currentFrame) return;
    setPngBusy(true);
    setErrorMsg(null);
    setLastMessage(null);
    try {
      const res = await exportFrameAsPng(currentFrame, media.name, {
        scale: pngScale,
        transparentBackground: transparentBg,
        includeWatermark: true,
      });
      setLastMessage(`Saved ${res.filename} (${res.width}×${res.height}px)`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to export PNG.");
    } finally {
      setPngBusy(false);
    }
  };

  const handleDownloadTxt = () => {
    if (!currentFrame) return;
    setErrorMsg(null);
    const filename = exportFrameAsTxt(currentFrame, media.name);
    setLastMessage(`Saved ${filename}`);
  };

  const handleCopyTxt = async () => {
    if (!currentFrame) return;
    setErrorMsg(null);
    const ok = await copyFrameTextToClipboard(currentFrame);
    if (ok) {
      setCopied(true);
      setLastMessage(
        `Copied ${currentFrame.cols}×${currentFrame.rows} character grid to clipboard`
      );
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      setErrorMsg("Clipboard write was denied by the browser. Use Download TXT instead.");
    }
  };

  const handleStartVideoExport = async () => {
    if (!media || !selectedFormat || !formatCheck.exportable || !isImageDurationValid) return;
    setErrorMsg(null);
    setLastMessage(null);
    setResultBlob(null);

    const controller = new AbortController();
    abortRef.current = controller;

    const bitrate =
      resolutionPreset === "1080p"
        ? 6_000_000
        : resolutionPreset === "720p"
          ? 3_500_000
          : 1_800_000;

    try {
      let res;
      if (media.kind === "image") {
        if (!currentFrame) {
          throw new Error("No image frame is ready to export.");
        }
        res = await exportAnimatedImageAsVideoLocally(
          currentFrame,
          media.name,
          {
            format: selectedFormat,
            targetWidth: targetVideoDims.width,
            targetHeight: targetVideoDims.height,
            fps: exportFps,
            bitrateBps: bitrate,
            charAspect: measureCharAspect(),
            animation,
            includeWatermark: true,
            totalDurationSec: parsedImageVideoDuration,
            startTime: useSegment ? segmentStart : 0,
            endTime: useSegment ? segmentEnd : undefined,
            textClips,
            audioClips,
            audioAssets,
            preserveAudio: effectivePreserveAudio,
          },
          controller.signal,
          (prog) => setExportProgress(prog)
        );
      } else {
        const start = useSegment ? segmentStart : 0;
        const end = useSegment ? segmentEnd : (media.duration ?? 0);
        res = await exportAsciiVideoLocally(
          media.objectUrl,
          media.name,
          {
            format: selectedFormat,
            startTime: start,
            endTime: end,
            targetWidth: targetVideoDims.width,
            targetHeight: targetVideoDims.height,
            fps: exportFps,
            preserveAudio: effectivePreserveAudio,
            bitrateBps: bitrate,
            settings,
            qualityMode,
            charAspect: measureCharAspect(),
            videoAudioVolume,
            videoAudioMuted,
            includeWatermark: true,
            animation,
            audioClips,
            audioAssets,
            textClips,
          },
          controller.signal,
          (prog) => setExportProgress(prog)
        );
      }

      setResultBlob({
        blob: res.blob,
        filename: res.filename,
        hasAudio: res.hasAudio,
      });
      triggerBlobDownload(res.blob, res.filename);
      setLastMessage(
        `Saved ${res.filename} (${formatBytes(res.blob.size)})${res.hasAudio ? " with audio" : " (video only)"}`
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setExportProgress({
          stage: "cancelled",
          percent: 0,
          elapsedMs: 0,
          estimatedRemainingMs: null,
          framesProcessed: 0,
          message: "Export cancelled. Temporary resources released.",
        });
      } else {
        const message = err instanceof Error ? err.message : "Local video export failed.";
        setErrorMsg(message);
        setExportProgress({
          stage: "error",
          percent: 0,
          elapsedMs: 0,
          estimatedRemainingMs: null,
          framesProcessed: 0,
          message,
        });
      }
    } finally {
      abortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    abortRef.current?.abort();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export ASCII media"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#060607]/80"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isExporting) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-[540px] max-h-[90vh] bg-[#141417] border border-[#2c2c33] rounded-t-[2px] sm:rounded-[2px] flex flex-col overflow-hidden"
        style={{ paddingBottom: "var(--safe-bottom)" }}
      >
        {/* Header */}
        <div className="h-12 px-4 border-b border-[#232328] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[13px] font-medium tracking-[0.02em] text-[#ececef]">
              Export locally
            </h2>
            <span className="font-mono text-[10px] tracking-[0.04em] uppercase text-[#6c6c77]">
              On-device
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            className="h-8 w-8 flex items-center justify-center text-[#8e8e98] hover:text-[#ececef] disabled:opacity-40 rounded-[2px]"
            aria-label="Close export dialog"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Underline Tabs */}
        <div className="flex items-center px-4 border-b border-[#232328] shrink-0">
          {(
            [
              { id: "png", label: "PNG Image", icon: ImageIcon, show: true },
              { id: "txt", label: "Plain Text", icon: FileText, show: true },
              { id: "video", label: "Video", icon: Film, show: canExportVideo },
            ] as const
          )
            .filter((t) => t.show)
            .map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  disabled={isExporting}
                  onClick={() => {
                    setTab(t.id);
                    setErrorMsg(null);
                    setLastMessage(null);
                  }}
                  className={`relative h-10 px-3 mr-1 flex items-center gap-1.5 text-[12px] transition-colors disabled:opacity-45 ${
                    active ? "text-[#ececef]" : "text-[#7a7a85] hover:text-[#c6c6ce]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" strokeWidth={1.75} />
                  {t.label}
                  {active && (
                    <span className="absolute left-2 right-2 bottom-0 h-[2px] bg-[#d48f38]" />
                  )}
                </button>
              );
            })}
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {tab === "png" && (
            <>
              <p className="text-[12px] text-[#9c9ca6] leading-relaxed">
                Renders the current ASCII frame directly on an offscreen canvas with exact colors,
                aspect ratio, and crisp glyph spacing.
              </p>

              <div>
                <span className="block text-[11px] text-[#b4b4bd] mb-1.5">Resolution scale</span>
                <div className="grid grid-cols-3 border border-[#2c2c33] rounded-[2px] overflow-hidden">
                  {([1, 2, 4] as const).map((s, idx) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setPngScale(s)}
                      className={`h-9 text-[12px] font-mono transition-colors ${
                        idx > 0 ? "border-l border-[#2c2c33]" : ""
                      } ${
                        pngScale === s
                          ? "bg-[#d48f38]/16 text-[#ececef] font-medium"
                          : "text-[#8e8e98] hover:text-[#ececef]"
                      }`}
                    >
                      {s}×
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 font-mono text-[11px] text-[#7a7a85] tabular-nums">
                  Output: {estimatedPngDims.w} × {estimatedPngDims.h} px
                </p>
              </div>

              <label className="flex items-center gap-2.5 text-[12px] text-[#c6c6ce] cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={transparentBg}
                  onChange={(e) => setTransparentBg(e.target.checked)}
                  className="w-4 h-4 accent-[#d48f38] rounded-[1px]"
                />
                Transparent background
              </label>

              <label className="flex items-center gap-2.5 text-[12px] text-[#c6c6ce] cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked
                  disabled
                  className="w-4 h-4 accent-[#d48f38] rounded-[1px]"
                />
                Watermark @Whosekirito (always on)
              </label>

              <button
                type="button"
                onClick={handleExportPng}
                disabled={!currentFrame || pngBusy}
                className="w-full h-10 flex items-center justify-center gap-2 text-[12px] font-medium bg-[#d48f38] hover:bg-[#e4a14d] disabled:bg-[#26262c] disabled:text-[#6c6c77] text-[#111113] rounded-[2px] transition-colors"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={2} />
                {pngBusy ? "Rendering PNG…" : "Download PNG"}
              </button>
            </>
          )}

          {tab === "txt" && (
            <>
              <div className="flex items-center justify-between text-[11px] font-mono text-[#8e8e98]">
                <span>
                  Grid: {currentFrame?.cols ?? 0} × {currentFrame?.rows ?? 0}
                </span>
                <span>
                  {currentFrame ? currentFrame.cols * currentFrame.rows : 0} characters
                </span>
              </div>

              <pre className="p-3 bg-[#0c0c0e] border border-[#232328] font-mono text-[9px] leading-[1.1] text-[#b4b4bd] overflow-x-auto max-h-[160px] select-all">
                {previewText || "No frame available."}
                {currentFrame && currentFrame.rows > 12 ? "\n…" : ""}
              </pre>

              <p className="text-[11px] text-[#7a7a85]">
                Exports raw monospace ASCII characters with exact line breaks — never a screenshot.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCopyTxt}
                  disabled={!currentFrame}
                  className="h-10 flex items-center justify-center gap-2 text-[12px] font-medium bg-[#d48f38] hover:bg-[#e4a14d] disabled:bg-[#26262c] disabled:text-[#6c6c77] text-[#111113] rounded-[2px] transition-colors"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5" strokeWidth={2} />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" strokeWidth={2} />
                      Copy ASCII text
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadTxt}
                  disabled={!currentFrame}
                  className="h-10 flex items-center justify-center gap-2 text-[12px] text-[#ececef] bg-[#1b1b20] hover:bg-[#24242b] border border-[#2e2e36] rounded-[2px] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Download .txt
                </button>
              </div>
            </>
          )}

          {tab === "video" && canExportVideo && (
            <>
              {!capabilities.mediaRecorder || !capabilities.canvasCaptureStream ? (
                <div className="p-3.5 border border-[#4a2e2e] bg-[#1f1515] text-[12px] text-[#e0b4b4] leading-relaxed">
                  Local video recording (MediaRecorder / canvas.captureStream) is not supported in
                  this browser. You can still export individual frames as PNG or TXT.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {/* Format selector populated ONLY from MediaRecorder.isTypeSupported */}
                  <div>
                    <label
                      htmlFor="export-format-sel"
                      className="block text-[11px] text-[#b4b4bd] mb-1.5"
                    >
                      Format (detected browser support)
                    </label>
                    <select
                      id="export-format-sel"
                      value={selectedFormat?.id ?? ""}
                      disabled={isExporting}
                      onChange={(e) => setSelectedFormatId(e.target.value)}
                      className="w-full h-9 px-2.5 text-[12px] bg-[#1a1a1e] text-[#ececef] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
                    >
                      {capabilities.supportedVideoFormats.map((fmt) => (
                        <option key={fmt.id} value={fmt.id}>
                          {fmt.label}
                          {!fmt.supportsAudio ? " — No audio" : ""}
                        </option>
                      ))}
                    </select>
                    {!capabilities.supportedVideoFormats.some((f) => f.container === "mp4") && (
                      <p className="mt-1 text-[10px] text-[#7a7a85]">
                        MP4 encoding is not natively supported by MediaRecorder in this browser;
                        WebM is provided for reliable local export.
                      </p>
                    )}
                    {/* Live pre-flight format support & exportability readout */}
                    {selectedFormat && (
                      <div
                        className={`mt-2 px-2.5 py-1.5 border rounded-[2px] flex items-center gap-1.5 text-[11px] ${
                          formatCheck.exportable
                            ? "border-[#2b4232] bg-[#131b15] text-[#9bd1aa]"
                            : "border-[#522c2c] bg-[#1e1414] text-[#e3a8a8]"
                        }`}
                      >
                        {formatCheck.exportable ? (
                          <Check className="w-3.5 h-3.5 shrink-0 text-[#5ea372]" strokeWidth={2} />
                        ) : (
                          <AlertCircle
                            className="w-3.5 h-3.5 shrink-0 text-[#d15858]"
                            strokeWidth={1.75}
                          />
                        )}
                        <span>{formatCheck.reason}</span>
                      </div>
                    )}
                  </div>

                  {/* Resolution + FPS */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="export-res-sel"
                        className="block text-[11px] text-[#b4b4bd] mb-1.5"
                      >
                        Resolution
                      </label>
                      <select
                        id="export-res-sel"
                        value={resolutionPreset}
                        disabled={isExporting}
                        onChange={(e) =>
                          setResolutionPreset(
                            e.target.value as "source" | "720p" | "1080p" | "480p"
                          )
                        }
                        className="w-full h-9 px-2.5 text-[12px] bg-[#1a1a1e] text-[#ececef] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
                      >
                        <option value="480p">480p</option>
                        <option value="720p">720p</option>
                        <option value="1080p">1080p</option>
                        <option value="source">Match source</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="export-fps-sel"
                        className="block text-[11px] text-[#b4b4bd] mb-1.5"
                      >
                        Frame rate
                      </label>
                      <select
                        id="export-fps-sel"
                        value={exportFps}
                        disabled={isExporting}
                        onChange={(e) => setExportFps(Number(e.target.value))}
                        className="w-full h-9 px-2.5 font-mono text-[12px] bg-[#1a1a1e] text-[#ececef] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
                      >
                        <option value={15}>15 fps</option>
                        <option value={24}>24 fps</option>
                        <option value={30}>30 fps</option>
                        <option value={60}>60 fps</option>
                      </select>
                    </div>
                  </div>

                  {/* Image video duration input (minimum 5s and never less than intro + outro) */}
                  {media.kind === "image" && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="export-img-duration"
                          className="text-[11px] text-[#b4b4bd]"
                        >
                          Video duration (seconds)
                        </label>
                        <span className="font-mono text-[10px] text-[#7a7a85] tabular-nums">
                          Min {minImageVideoDuration.toFixed(1)}s
                          {animTotalDur > 0 ? ` (intro+outro: ${animTotalDur.toFixed(1)}s)` : ""}
                        </span>
                      </div>
                      <input
                        id="export-img-duration"
                        type="number"
                        step="0.5"
                        min={minImageVideoDuration}
                        max={300}
                        disabled={isExporting}
                        value={imageVideoDurationInput}
                        onChange={(e) => setImageVideoDurationInput(e.target.value)}
                        onBlur={() => {
                          if (!Number.isFinite(parsedImageVideoDuration) || parsedImageVideoDuration < minImageVideoDuration) {
                            setImageVideoDurationInput(minImageVideoDuration.toFixed(1));
                          } else if (parsedImageVideoDuration > 300) {
                            setImageVideoDurationInput("300");
                          }
                        }}
                        className={`w-full h-9 px-2.5 font-mono text-[12px] bg-[#1a1a1e] text-[#ececef] border rounded-[2px] focus:outline-none ${
                          isImageDurationValid
                            ? "border-[#2c2c33] focus:border-[#d48f38]"
                            : "border-[#d15858] focus:border-[#d15858]"
                        }`}
                      />
                      {!isImageDurationValid && (
                        <p className="mt-1 text-[10px] text-[#e3a8a8]">
                          Duration must be at least {minImageVideoDuration.toFixed(1)}s (minimum 5s and not less than intro + outro animation time).
                        </p>
                      )}
                    </div>
                  )}

                  {/* Summary spec line */}
                  <div className="py-2 border-y border-[#232328] flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[#8e8e98] tabular-nums">
                    <span>
                      {targetVideoDims.width}×{targetVideoDims.height} · {exportFps} fps
                    </span>
                    <span>
                      {settings.cols} cols · {settings.colorMode}
                    </span>
                    <span>
                      {(media.kind === "video"
                        ? useSegment
                          ? segmentEnd - segmentStart
                          : (media.duration ?? 0)
                        : isImageDurationValid
                          ? parsedImageVideoDuration
                          : minImageVideoDuration
                      ).toFixed(1)}
                      s
                    </span>
                  </div>

                  {/* Segment option (videos only; images use explicit Video duration above) */}
                  {media.kind === "video" && (
                    <label className="flex items-center justify-between gap-2 text-[12px] text-[#c6c6ce] cursor-pointer min-h-[32px]">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={useSegment}
                          disabled={isExporting}
                          onChange={(e) => setUseSegment(e.target.checked)}
                          className="w-4 h-4 accent-[#d48f38] rounded-[1px]"
                        />
                        Export trimmed range only
                      </span>
                      <span className="font-mono text-[10px] text-[#7a7a85] tabular-nums">
                        {formatTimecode(segmentStart)}–{formatTimecode(segmentEnd)}
                      </span>
                    </label>
                  )}

                  {/* Audio option (videos or images with uploaded music clips) */}
                  {(media.kind === "video" || hasUploadedAudio) && (
                    <label className="flex items-center justify-between gap-2 text-[12px] text-[#c6c6ce] cursor-pointer min-h-[32px]">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={effectivePreserveAudio}
                          disabled={isExporting || !selectedFormat?.supportsAudio}
                          onChange={(e) => setPreserveAudio(e.target.checked)}
                          className="w-4 h-4 accent-[#d48f38] rounded-[1px]"
                        />
                        Preserve audio tracks
                      </span>
                      <span className="font-mono text-[10px] text-[#7a7a85]">
                        {capabilities.webAudio ? "Web Audio API" : "Limited"}
                      </span>
                    </label>
                  )}

                  {/* Watermark toggle */}
                  <label className="flex items-center justify-between gap-2 text-[12px] text-[#c6c6ce] cursor-pointer min-h-[32px]">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked
                        disabled
                        className="w-4 h-4 accent-[#d48f38] rounded-[1px]"
                      />
                      Watermark @Whosekirito (always on)
                    </span>
                    <span className="font-mono text-[10px] text-[#7a7a85]">Bottom right</span>
                  </label>

                  <p className="text-[11px] text-[#7a7a85] leading-relaxed">
                    Recording runs in real time inside this tab using your browser&apos;s local
                    encoder. Keep this tab active until encoding completes.
                  </p>

                  {(audioClips.length > 0 || textClips.length > 0) && (
                    <div className="py-1.5 px-2.5 bg-[#19191d] border border-[#2c2c33] font-mono text-[10px] text-[#d48f38] rounded-[2px]">
                      Mix includes:{" "}
                      {audioClips.length > 0 ? `${audioClips.length} audio clip${audioClips.length > 1 ? "s" : ""}` : ""}
                      {audioClips.length > 0 && textClips.length > 0 ? " · " : ""}
                      {textClips.length > 0 ? `${textClips.length} text overlay${textClips.length > 1 ? "s" : ""}` : ""}
                    </div>
                  )}

                  {/* Progress readout */}
                  {exportProgress && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-[#d6d6dc]">{exportProgress.message}</span>
                        <span className="text-[#d48f38] tabular-nums">
                          {exportProgress.percent}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-[#232328] overflow-hidden">
                        <div
                          className="h-full bg-[#d48f38] transition-[width] duration-150"
                          style={{ width: `${exportProgress.percent}%` }}
                        />
                      </div>
                      {isExporting && exportProgress.estimatedRemainingMs !== null && (
                        <p className="font-mono text-[10px] text-[#6c6c77] tabular-nums">
                          Est. remaining:{" "}
                          {Math.max(1, Math.ceil(exportProgress.estimatedRemainingMs / 1000))}s
                        </p>
                      )}
                    </div>
                  )}

                  {/* Action button */}
                  <div className="flex items-center gap-2 pt-1">
                    {isExporting ? (
                      <button
                        type="button"
                        onClick={handleCancelExport}
                        className="w-full h-10 text-[12px] font-medium bg-[#2a1f1f] hover:bg-[#382727] text-[#ececef] border border-[#5a3333] rounded-[2px] transition-colors"
                      >
                        Cancel export
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartVideoExport}
                        disabled={!selectedFormat || !formatCheck.exportable || !isImageDurationValid}
                        className="w-full h-10 flex items-center justify-center gap-2 text-[12px] font-medium bg-[#d48f38] hover:bg-[#e4a14d] disabled:bg-[#26262c] disabled:text-[#6c6c77] text-[#111113] rounded-[2px] transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Download className="w-3.5 h-3.5" strokeWidth={2} />
                        Start local video export
                      </button>
                    )}
                  </div>

                  {resultBlob && !isExporting && (
                    <button
                      type="button"
                      onClick={() => triggerBlobDownload(resultBlob.blob, resultBlob.filename)}
                      className="w-full h-9 text-[11px] text-[#d6d6dc] bg-[#1a1a1f] hover:bg-[#232329] border border-[#2c2c33] rounded-[2px]"
                    >
                      Save {resultBlob.filename} again ({formatBytes(resultBlob.blob.size)})
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* Status & Error feedback */}
          {errorMsg && (
            <div className="p-3 border border-[#522c2c] bg-[#1e1414] flex items-start gap-2 text-[12px] text-[#e3a8a8] rounded-[2px]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#d15858]" strokeWidth={1.75} />
              <span>{errorMsg}</span>
            </div>
          )}

          {lastMessage && !errorMsg && (
            <div className="p-2.5 border border-[#2b4232] bg-[#131b15] flex items-center gap-2 text-[12px] text-[#a5d4b2] rounded-[2px]">
              <Check className="w-4 h-4 shrink-0 text-[#5ea372]" strokeWidth={2} />
              <span>{lastMessage}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
