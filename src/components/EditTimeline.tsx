"use client";

import React, { useCallback, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Music,
  Pause,
  Play,
  Plus,
  Scissors,
  Trash2,
  Type,
  Volume2,
  VolumeX,
} from "lucide-react";
import { formatTimecode } from "@/engine/mediaLoader";
import {
  FONT_FAMILY_OPTIONS,
  TEXT_STYLE_PRESETS,
  type AudioAsset,
  type AudioClip,
  type SelectedClipRef,
  type TextAlignMode,
  type TextFontFamily,
  type TextOverlayClip,
  type TextStylePreset,
} from "@/engine/timelineTypes";
import RangeControl from "./ui/RangeControl";

interface EditTimelineProps {
  videoName: string;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  isMuted: boolean;
  playbackRate: number;
  audioAssets: AudioAsset[];
  audioClips: AudioClip[];
  textClips: TextOverlayClip[];
  selectedClip: SelectedClipRef;
  hasExtractedVideoAudio: boolean;
  showWatermark: boolean;
  onTogglePlay: () => void;
  onStepFrame: (delta: number) => void;
  onSeek: (time: number) => void;
  onToggleMute: () => void;
  onToggleWatermark: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onSelectClip: (clip: SelectedClipRef) => void;
  onUploadAudioClick: () => void;
  onExtractVideoAudio: () => void;
  onAddTextClip: () => void;
  onUpdateAudioClip: (id: string, patch: Partial<AudioClip>) => void;
  onDuplicateAudioClip: (id: string) => void;
  onSplitAudioClip: (id: string) => void;
  onDeleteAudioClip: (id: string) => void;
  onUpdateTextClip: (id: string, patch: Partial<TextOverlayClip>) => void;
  onDuplicateTextClip: (id: string) => void;
  onSplitTextClip: (id: string) => void;
  onDeleteTextClip: (id: string) => void;
}

const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

type DragState = {
  kind: "audio" | "text";
  id: string;
  mode: "move" | "trim-start" | "trim-end";
  startX: number;
  trackWidth: number;
  origStart: number;
  origDuration: number;
  origOffset: number;
  sourceDuration: number;
};

export default function EditTimeline({
  videoName,
  currentTime,
  duration,
  isPlaying,
  isMuted,
  playbackRate,
  audioAssets,
  audioClips,
  textClips,
  selectedClip,
  hasExtractedVideoAudio,
  showWatermark,
  onTogglePlay,
  onStepFrame,
  onSeek,
  onToggleMute,
  onToggleWatermark,
  onPlaybackRateChange,
  onSelectClip,
  onUploadAudioClick,
  onExtractVideoAudio,
  onAddTextClip,
  onUpdateAudioClip,
  onDuplicateAudioClip,
  onSplitAudioClip,
  onDeleteAudioClip,
  onUpdateTextClip,
  onDuplicateTextClip,
  onSplitTextClip,
  onDeleteTextClip,
}: EditTimelineProps) {
  const lanesRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [scrubbing, setScrubbing] = useState(false);

  const safeDuration = Math.max(0.5, duration);
  const playPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));

  const seekFromClientX = useCallback(
    (clientX: number) => {
      const rect = lanesRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      onSeek(ratio * safeDuration);
    },
    [safeDuration, onSeek]
  );

  const beginClipDrag = (
    e: React.PointerEvent,
    state: Omit<DragState, "startX" | "trackWidth">
  ) => {
    e.stopPropagation();
    const rect = lanesRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onSelectClip({ kind: state.kind, id: state.id });
    setDrag({
      ...state,
      startX: e.clientX,
      trackWidth: rect.width,
    });
  };

  const handleDragMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dt = (dx / Math.max(1, drag.trackWidth)) * safeDuration;
    const minDur = 0.25;

    if (drag.mode === "move") {
      const nextStart = Math.max(0, Math.min(safeDuration - drag.origDuration, drag.origStart + dt));
      if (drag.kind === "audio") {
        onUpdateAudioClip(drag.id, { startTime: nextStart });
      } else {
        onUpdateTextClip(drag.id, { startTime: nextStart });
      }
    } else if (drag.mode === "trim-start") {
      const maxDelta = drag.origDuration - minDur;
      const minDelta =
        drag.kind === "audio"
          ? -Math.min(drag.origStart, drag.origOffset)
          : -drag.origStart;
      const clampedDt = Math.max(minDelta, Math.min(maxDelta, dt));
      const nextStart = drag.origStart + clampedDt;
      const nextDur = drag.origDuration - clampedDt;
      if (drag.kind === "audio") {
        onUpdateAudioClip(drag.id, {
          startTime: nextStart,
          duration: nextDur,
          sourceOffset: Math.max(0, drag.origOffset + clampedDt),
        });
      } else {
        onUpdateTextClip(drag.id, { startTime: nextStart, duration: nextDur });
      }
    } else {
      const maxDur =
        drag.kind === "audio"
          ? Math.min(safeDuration - drag.origStart, drag.sourceDuration - drag.origOffset)
          : safeDuration - drag.origStart;
      const nextDur = Math.max(minDur, Math.min(Math.max(minDur, maxDur), drag.origDuration + dt));
      if (drag.kind === "audio") {
        onUpdateAudioClip(drag.id, { duration: nextDur });
      } else {
        onUpdateTextClip(drag.id, { duration: nextDur });
      }
    }
  };

  const endDrag = () => setDrag(null);

  const selectedAudio =
    selectedClip?.kind === "audio"
      ? (audioClips.find((c) => c.id === selectedClip.id) ?? null)
      : null;
  const selectedText =
    selectedClip?.kind === "text"
      ? (textClips.find((c) => c.id === selectedClip.id) ?? null)
      : null;

  const assetMap = new Map(audioAssets.map((a) => [a.id, a]));

  // Generate clean tick marks for time ruler
  const tickStep = safeDuration <= 10 ? 1 : safeDuration <= 30 ? 5 : safeDuration <= 120 ? 10 : 30;
  const ticks: number[] = [];
  for (let t = 0; t <= safeDuration; t += tickStep) {
    ticks.push(t);
  }

  return (
    <div
      aria-label="Multi-track video timeline editor"
      className="w-full bg-[#101012] border-t border-[#232328] flex flex-col shrink-0 select-none"
      onPointerMove={handleDragMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      {/* Editor Transport & Action Toolbar */}
      <div className="px-3 py-1.5 border-b border-[#1f1f24] flex flex-wrap items-center justify-between gap-2">
        {/* Left: Transport */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onTogglePlay}
            className="h-8 min-w-[34px] px-2 flex items-center justify-center bg-[#ececef] hover:bg-white text-[#111113] rounded-[2px]"
            aria-label={isPlaying ? "Pause" : "Play"}
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onStepFrame(-1)}
            className="h-8 w-8 flex items-center justify-center text-[#8e8e98] hover:text-[#ececef] hover:bg-[#1c1c21] rounded-[2px]"
            aria-label="Previous frame"
          >
            <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => onStepFrame(1)}
            className="h-8 w-8 flex items-center justify-center text-[#8e8e98] hover:text-[#ececef] hover:bg-[#1c1c21] rounded-[2px]"
            aria-label="Next frame"
          >
            <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
          <span className="ml-1.5 font-mono text-[11px] tabular-nums text-[#d6d6dc]">
            {formatTimecode(currentTime)}
            <span className="text-[#565660] mx-1">/</span>
            <span className="text-[#7a7a85]">{formatTimecode(safeDuration)}</span>
          </span>
          <button
            type="button"
            onClick={onToggleMute}
            className="ml-1 h-8 w-8 flex items-center justify-center text-[#8e8e98] hover:text-[#ececef] hover:bg-[#1c1c21] rounded-[2px]"
            aria-label={isMuted ? "Unmute" : "Mute"}
          >
            {isMuted ? (
              <VolumeX className="w-3.5 h-3.5 text-[#d48f38]" strokeWidth={1.75} />
            ) : (
              <Volume2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            )}
          </button>
          <select
            value={playbackRate}
            onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
            aria-label="Playback speed"
            className="h-8 px-1.5 font-mono text-[10px] bg-[#18181c] text-[#d6d6dc] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
          >
            {SPEED_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}×
              </option>
            ))}
          </select>

          <label
            className={`h-8 px-2 flex items-center gap-1 text-[10px] rounded-[2px] border cursor-pointer transition-colors select-none ${
              showWatermark
                ? "border-[#d48f38] bg-[#d48f38]/12 text-[#ececef]"
                : "border-[#2c2c33] bg-[#18181c] text-[#8e8e98] hover:text-[#ececef]"
            }`}
            title="Watermark @Whosekirito — always on"
          >
            <input
              type="checkbox"
              checked
              disabled
              onChange={onToggleWatermark}
              className="w-3 h-3 accent-[#d48f38] rounded-[1px]"
            />
            <span>Watermark</span>
          </label>
        </div>

        {/* Right: Add + Selected Clip Tools */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onAddTextClip}
            className="h-8 px-2.5 flex items-center gap-1 text-[11px] text-[#ececef] bg-[#19191d] hover:bg-[#232329] border border-[#2c2c33] rounded-[2px]"
          >
            <Type className="w-3 h-3 text-[#d48f38]" strokeWidth={1.75} />
            Text
          </button>
          <button
            type="button"
            onClick={onUploadAudioClick}
            className="h-8 px-2.5 flex items-center gap-1 text-[11px] text-[#ececef] bg-[#19191d] hover:bg-[#232329] border border-[#2c2c33] rounded-[2px]"
          >
            <Plus className="w-3 h-3 text-[#d48f38]" strokeWidth={1.75} />
            Audio
          </button>
          <button
            type="button"
            onClick={onExtractVideoAudio}
            disabled={hasExtractedVideoAudio}
            className="h-8 px-2.5 flex items-center gap-1 text-[11px] text-[#c6c6ce] bg-[#19191d] hover:bg-[#232329] disabled:opacity-40 border border-[#2c2c33] rounded-[2px]"
            title="Extract original video audio into an editable clip"
          >
            <Music className="w-3 h-3 text-[#a0a0aa]" strokeWidth={1.75} />
            <span className="hidden sm:inline">Extract</span>
          </button>

          {(selectedAudio || selectedText) && (
            <>
              <div className="h-4 w-px bg-[#2a2a31] mx-0.5" aria-hidden="true" />
              <button
                type="button"
                onClick={() =>
                  selectedAudio
                    ? onSplitAudioClip(selectedAudio.id)
                    : selectedText && onSplitTextClip(selectedText.id)
                }
                className="h-8 px-2 flex items-center gap-1 text-[11px] text-[#c6c6ce] hover:text-[#ececef] hover:bg-[#1e1e24] rounded-[2px]"
                title="Split selected clip at playhead"
              >
                <Scissors className="w-3 h-3" strokeWidth={1.75} />
                <span className="hidden sm:inline">Split</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  selectedAudio
                    ? onDuplicateAudioClip(selectedAudio.id)
                    : selectedText && onDuplicateTextClip(selectedText.id)
                }
                className="h-8 px-2 flex items-center gap-1 text-[11px] text-[#c6c6ce] hover:text-[#ececef] hover:bg-[#1e1e24] rounded-[2px]"
                title="Duplicate selected clip"
              >
                <Copy className="w-3 h-3" strokeWidth={1.75} />
                <span className="hidden sm:inline">Copy</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  selectedAudio
                    ? onDeleteAudioClip(selectedAudio.id)
                    : selectedText && onDeleteTextClip(selectedText.id)
                }
                className="h-8 px-2 flex items-center gap-1 text-[11px] text-[#d15858] hover:bg-[#241818] rounded-[2px]"
                title="Delete selected clip"
              >
                <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                <span className="hidden sm:inline">Delete</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Multi-Track Timeline Grid */}
      <div className="flex min-w-0 overflow-x-auto">
        {/* Track Labels Column */}
        <div className="w-[74px] sm:w-[92px] shrink-0 bg-[#121215] border-r border-[#232328] flex flex-col font-mono text-[10px] uppercase tracking-[0.05em] text-[#7a7a85]">
          <div className="h-5 border-b border-[#1f1f24]" />
          <div className="h-8 px-2 border-b border-[#1d1d22] flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 bg-[#8e8e98]" />
            Video
          </div>
          <div className="h-9 px-2 border-b border-[#1d1d22] flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 bg-[#d48f38]" />
            Text
          </div>
          <div className="h-11 px-2 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 bg-[#5ea372]" />
            Audio
          </div>
        </div>

        {/* Lanes Container */}
        <div
          ref={lanesRef}
          className="relative flex-1 min-w-[260px] flex flex-col bg-[#0d0d0f]"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("[data-clip]")) return;
            onSelectClip(null);
          }}
        >
          {/* Time Ruler (clickable / scrubbable) */}
          <div
            className="relative h-5 border-b border-[#1f1f24] cursor-ew-resize touch-none"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setScrubbing(true);
              seekFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (!scrubbing) return;
              seekFromClientX(e.clientX);
            }}
            onPointerUp={() => setScrubbing(false)}
            onPointerCancel={() => setScrubbing(false)}
          >
            {ticks.map((t) => {
              const left = (t / safeDuration) * 100;
              return (
                <div
                  key={t}
                  className="absolute top-0 bottom-0 flex flex-col justify-end pointer-events-none"
                  style={{ left: `${left}%` }}
                >
                  <span className="pl-1 font-mono text-[9px] text-[#666670] leading-none mb-0.5 tabular-nums">
                    {formatTimecode(t).replace(".0", "")}
                  </span>
                  <div className="w-px h-1.5 bg-[#34343b]" />
                </div>
              );
            })}
          </div>

          {/* Track 1: Video */}
          <div className="relative h-8 border-b border-[#1d1d22] p-1">
            <div className="h-full w-full bg-[#1a1a1f] border border-[#2f2f37] rounded-[1px] px-2 flex items-center justify-between overflow-hidden">
              <span className="font-mono text-[10px] text-[#b4b4bd] truncate">{videoName}</span>
              <span className="font-mono text-[9px] text-[#6c6c77] shrink-0 ml-2 tabular-nums">
                {formatTimecode(safeDuration)}
              </span>
            </div>
          </div>

          {/* Track 2: Text Overlays */}
          <div className="relative h-9 border-b border-[#1d1d22]">
            {textClips.length === 0 && (
              <div className="absolute inset-0 flex items-center px-3 font-mono text-[10px] text-[#4c4c56] pointer-events-none">
                No text overlays — click + Text to add
              </div>
            )}
            {textClips.map((clip) => {
              const left = (clip.startTime / safeDuration) * 100;
              const width = Math.max(2, (clip.duration / safeDuration) * 100);
              const active = selectedClip?.kind === "text" && selectedClip.id === clip.id;
              return (
                <div
                  key={clip.id}
                  data-clip="true"
                  onPointerDown={(e) =>
                    beginClipDrag(e, {
                      kind: "text",
                      id: clip.id,
                      mode: "move",
                      origStart: clip.startTime,
                      origDuration: clip.duration,
                      origOffset: 0,
                      sourceDuration: safeDuration,
                    })
                  }
                  style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%` }}
                  className={`absolute top-1 bottom-1 rounded-[2px] border flex items-center overflow-hidden cursor-grab active:cursor-grabbing touch-none ${
                    active
                      ? "bg-[#d48f38]/28 border-[#d48f38] text-[#ececef] z-10"
                      : "bg-[#2a2217] border-[#6d5027] text-[#e0c396] hover:border-[#b37e35]"
                  }`}
                >
                  {/* Left trim handle */}
                  <div
                    onPointerDown={(e) =>
                      beginClipDrag(e, {
                        kind: "text",
                        id: clip.id,
                        mode: "trim-start",
                        origStart: clip.startTime,
                        origDuration: clip.duration,
                        origOffset: 0,
                        sourceDuration: safeDuration,
                      })
                    }
                    className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-[#d48f38]/35 hover:bg-[#d48f38]"
                    title="Trim start"
                  />
                  <span className="px-2.5 font-mono text-[10px] truncate pointer-events-none">
                    {clip.text || "Text"}
                  </span>
                  {/* Right trim handle */}
                  <div
                    onPointerDown={(e) =>
                      beginClipDrag(e, {
                        kind: "text",
                        id: clip.id,
                        mode: "trim-end",
                        origStart: clip.startTime,
                        origDuration: clip.duration,
                        origOffset: 0,
                        sourceDuration: safeDuration,
                      })
                    }
                    className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-[#d48f38]/35 hover:bg-[#d48f38]"
                    title="Trim end"
                  />
                </div>
              );
            })}
          </div>

          {/* Track 3: Audio / Music Clips */}
          <div className="relative h-11">
            {audioClips.length === 0 && (
              <div className="absolute inset-0 flex items-center px-3 font-mono text-[10px] text-[#4c4c56] pointer-events-none">
                No audio clips — Extract video audio or upload music
              </div>
            )}
            {audioClips.map((clip) => {
              const asset = assetMap.get(clip.assetId);
              const left = (clip.startTime / safeDuration) * 100;
              const width = Math.max(2, (clip.duration / safeDuration) * 100);
              const active = selectedClip?.kind === "audio" && selectedClip.id === clip.id;
              const peaks = asset?.peaks ?? [];
              const startIdx = Math.floor((clip.sourceOffset / Math.max(0.01, clip.sourceDuration)) * peaks.length);
              const endIdx = Math.max(
                startIdx + 1,
                Math.ceil(((clip.sourceOffset + clip.duration) / Math.max(0.01, clip.sourceDuration)) * peaks.length)
              );
              const slice = peaks.slice(startIdx, endIdx);

              return (
                <div
                  key={clip.id}
                  data-clip="true"
                  onPointerDown={(e) =>
                    beginClipDrag(e, {
                      kind: "audio",
                      id: clip.id,
                      mode: "move",
                      origStart: clip.startTime,
                      origDuration: clip.duration,
                      origOffset: clip.sourceOffset,
                      sourceDuration: clip.sourceDuration,
                    })
                  }
                  style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%` }}
                  className={`absolute top-1 bottom-1 rounded-[2px] border overflow-hidden cursor-grab active:cursor-grabbing touch-none ${
                    active
                      ? "bg-[#1a2c20] border-[#5ea372] text-[#ececef] z-10"
                      : "bg-[#142018] border-[#30543b] text-[#a6cfb2] hover:border-[#4b855c]"
                  } ${clip.muted ? "opacity-45" : ""}`}
                >
                  {/* Waveform bars */}
                  <div className="absolute inset-0 flex items-center gap-px px-1.5 opacity-45 pointer-events-none">
                    {slice.map((p, i) => (
                      <div
                        key={i}
                        className="flex-1 bg-[#5ea372]"
                        style={{ height: `${Math.max(12, Math.round(p * 86))}%` }}
                      />
                    ))}
                  </div>

                  {/* Trim Left */}
                  <div
                    onPointerDown={(e) =>
                      beginClipDrag(e, {
                        kind: "audio",
                        id: clip.id,
                        mode: "trim-start",
                        origStart: clip.startTime,
                        origDuration: clip.duration,
                        origOffset: clip.sourceOffset,
                        sourceDuration: clip.sourceDuration,
                      })
                    }
                    className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-[#5ea372]/40 hover:bg-[#5ea372]"
                    title="Trim audio start"
                  />

                  <span className="relative z-10 block px-2.5 pt-0.5 font-mono text-[10px] truncate pointer-events-none">
                    {clip.label}
                    {clip.muted ? " (muted)" : ""}
                  </span>

                  {/* Trim Right */}
                  <div
                    onPointerDown={(e) =>
                      beginClipDrag(e, {
                        kind: "audio",
                        id: clip.id,
                        mode: "trim-end",
                        origStart: clip.startTime,
                        origDuration: clip.duration,
                        origOffset: clip.sourceOffset,
                        sourceDuration: clip.sourceDuration,
                      })
                    }
                    className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-[#5ea372]/40 hover:bg-[#5ea372]"
                    title="Trim audio end"
                  />
                </div>
              );
            })}
          </div>

          {/* Vertical Playhead Line */}
          <div
            className="absolute top-0 bottom-0 w-px bg-[#d48f38] pointer-events-none z-20"
            style={{ left: `${playPct}%` }}
          >
            <div className="w-[9px] h-[9px] -ml-[4px] bg-[#d48f38]" />
          </div>
        </div>
      </div>

      {/* Contextual Inspector Strip for Selected Audio Clip */}
      {selectedAudio && (
        <div className="px-3 py-2.5 border-t border-[#232328] bg-[#131316] flex flex-wrap items-center gap-4">
          <div className="min-w-[140px]">
            <div className="text-[10px] font-mono uppercase tracking-[0.06em] text-[#5ea372]">
              {selectedAudio.isFromVideo ? "Video audio clip" : "Audio clip"}
            </div>
            <div className="text-[12px] text-[#ececef] truncate max-w-[200px]">
              {selectedAudio.label}
            </div>
          </div>

          <div className="w-[150px]">
            <RangeControl
              label="Volume"
              value={Math.round(selectedAudio.volume * 100)}
              min={0}
              max={100}
              unit="%"
              disabled={selectedAudio.muted}
              defaultValue={100}
              onChange={(v) => onUpdateAudioClip(selectedAudio.id, { volume: v / 100 })}
            />
          </div>

          <div className="w-[130px]">
            <RangeControl
              label="Trim start"
              value={Number(selectedAudio.sourceOffset.toFixed(1))}
              min={0}
              max={Math.max(0, Number((selectedAudio.sourceDuration - 0.3).toFixed(1)))}
              step={0.1}
              unit="s"
              onChange={(offset) => {
                const maxDur = Math.max(0.25, selectedAudio.sourceDuration - offset);
                onUpdateAudioClip(selectedAudio.id, {
                  sourceOffset: offset,
                  duration: Math.min(selectedAudio.duration, maxDur),
                });
              }}
            />
          </div>

          <div className="w-[130px]">
            <RangeControl
              label="Duration"
              value={Number(selectedAudio.duration.toFixed(1))}
              min={0.3}
              max={Math.max(
                0.3,
                Number(
                  Math.min(
                    safeDuration - selectedAudio.startTime,
                    selectedAudio.sourceDuration - selectedAudio.sourceOffset
                  ).toFixed(1)
                )
              )}
              step={0.1}
              unit="s"
              onChange={(d) => onUpdateAudioClip(selectedAudio.id, { duration: d })}
            />
          </div>

          <button
            type="button"
            onClick={() => onUpdateAudioClip(selectedAudio.id, { muted: !selectedAudio.muted })}
            className={`h-8 px-2.5 text-[11px] rounded-[2px] border transition-colors ${
              selectedAudio.muted
                ? "border-[#d48f38] bg-[#d48f38]/14 text-[#d48f38]"
                : "border-[#2c2c33] text-[#c6c6ce] hover:text-[#ececef]"
            }`}
          >
            {selectedAudio.muted ? "Unmute" : "Mute"}
          </button>

          <span className="ml-auto font-mono text-[10px] text-[#7a7a85] tabular-nums">
            {formatTimecode(selectedAudio.startTime)} →{" "}
            {formatTimecode(selectedAudio.startTime + selectedAudio.duration)}
          </span>
        </div>
      )}

      {/* Contextual Inspector Strip for Selected Text Clip */}
      {selectedText && (
        <div className="px-3 py-2.5 border-t border-[#232328] bg-[#131316] space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
            <div className="sm:col-span-5">
              <label
                htmlFor="edit-text-value"
                className="block text-[10px] font-mono uppercase tracking-[0.05em] text-[#d48f38] mb-1"
              >
                Text content (drag on preview to move)
              </label>
              <input
                id="edit-text-value"
                type="text"
                value={selectedText.text}
                onChange={(e) => onUpdateTextClip(selectedText.id, { text: e.target.value })}
                className="w-full h-8 px-2 text-[12px] bg-[#0e0e10] text-[#ececef] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
              />
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="edit-text-font"
                className="block text-[10px] uppercase tracking-[0.05em] text-[#7a7a85] mb-1"
              >
                Font
              </label>
              <select
                id="edit-text-font"
                value={selectedText.fontFamily}
                onChange={(e) =>
                  onUpdateTextClip(selectedText.id, { fontFamily: e.target.value as TextFontFamily })
                }
                className="w-full h-8 px-2 text-[11px] bg-[#1a1a1f] text-[#ececef] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
              >
                {FONT_FAMILY_OPTIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="edit-text-style"
                className="block text-[10px] uppercase tracking-[0.05em] text-[#7a7a85] mb-1"
              >
                Style
              </label>
              <select
                id="edit-text-style"
                value={selectedText.stylePreset}
                onChange={(e) => {
                  const id = e.target.value as TextStylePreset;
                  const preset = TEXT_STYLE_PRESETS.find((p) => p.id === id);
                  onUpdateTextClip(selectedText.id, {
                    stylePreset: id,
                    ...(preset ? preset.defaults : {}),
                  });
                }}
                className="w-full h-8 px-2 text-[11px] bg-[#1a1a1f] text-[#ececef] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
              >
                {TEXT_STYLE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 flex items-center gap-1">
              <button
                type="button"
                onClick={() => onUpdateTextClip(selectedText.id, { bold: !selectedText.bold })}
                className={`h-8 flex-1 text-[11px] font-semibold border rounded-[2px] ${
                  selectedText.bold
                    ? "border-[#d48f38] bg-[#d48f38]/14 text-[#ececef]"
                    : "border-[#2c2c33] text-[#8e8e98]"
                }`}
                aria-label="Toggle bold"
              >
                B
              </button>
              <button
                type="button"
                onClick={() => onUpdateTextClip(selectedText.id, { italic: !selectedText.italic })}
                className={`h-8 flex-1 text-[11px] italic border rounded-[2px] ${
                  selectedText.italic
                    ? "border-[#d48f38] bg-[#d48f38]/14 text-[#ececef]"
                    : "border-[#2c2c33] text-[#8e8e98]"
                }`}
                aria-label="Toggle italic"
              >
                I
              </button>
              {(["left", "center", "right"] as TextAlignMode[]).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => onUpdateTextClip(selectedText.id, { align: a })}
                  className={`h-8 flex-1 font-mono text-[10px] uppercase border rounded-[2px] ${
                    selectedText.align === a
                      ? "border-[#d48f38] bg-[#d48f38]/14 text-[#ececef]"
                      : "border-[#2c2c33] text-[#8e8e98]"
                  }`}
                  title={`Align ${a}`}
                >
                  {a[0]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="w-[120px]">
              <RangeControl
                label="Size"
                value={selectedText.fontSize}
                min={14}
                max={120}
                unit="px"
                defaultValue={40}
                onChange={(fontSize) => onUpdateTextClip(selectedText.id, { fontSize })}
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase text-[#7a7a85]">Text</span>
              <input
                type="color"
                className="studio-color"
                aria-label="Text color"
                value={selectedText.color}
                onChange={(e) => onUpdateTextClip(selectedText.id, { color: e.target.value })}
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase text-[#7a7a85]">BG</span>
              <input
                type="color"
                className="studio-color"
                aria-label="Text background color"
                value={selectedText.backgroundColor}
                onChange={(e) =>
                  onUpdateTextClip(selectedText.id, { backgroundColor: e.target.value })
                }
              />
            </div>

            <div className="w-[120px]">
              <RangeControl
                label="BG opacity"
                value={Math.round(selectedText.backgroundOpacity * 100)}
                min={0}
                max={100}
                unit="%"
                defaultValue={82}
                onChange={(v) =>
                  onUpdateTextClip(selectedText.id, { backgroundOpacity: v / 100 })
                }
              />
            </div>

            <div className="w-[110px]">
              <RangeControl
                label="Duration"
                value={Number(selectedText.duration.toFixed(1))}
                min={0.3}
                max={Math.max(0.3, Number((safeDuration - selectedText.startTime).toFixed(1)))}
                step={0.1}
                unit="s"
                onChange={(duration) => onUpdateTextClip(selectedText.id, { duration })}
              />
            </div>

            <span className="ml-auto font-mono text-[10px] text-[#7a7a85] tabular-nums">
              {formatTimecode(selectedText.startTime)} →{" "}
              {formatTimecode(selectedText.startTime + selectedText.duration)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
