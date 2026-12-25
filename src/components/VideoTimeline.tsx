"use client";

import React, { useCallback, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Volume2,
  VolumeX,
} from "lucide-react";
import { formatTimecode } from "@/engine/mediaLoader";

interface VideoTimelineProps {
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  isMuted: boolean;
  playbackRate: number;
  segmentStart: number;
  segmentEnd: number;
  showSegmentControls: boolean;
  showWatermark: boolean;
  onTogglePlay: () => void;
  onReplay: () => void;
  onSeek: (time: number) => void;
  onStepFrame: (deltaFrames: number) => void;
  onToggleMute: () => void;
  onToggleWatermark: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onSegmentChange: (start: number, end: number) => void;
  onToggleSegmentControls: () => void;
}

const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

export default function VideoTimeline({
  currentTime,
  duration,
  isPlaying,
  isMuted,
  playbackRate,
  segmentStart,
  segmentEnd,
  showSegmentControls,
  showWatermark,
  onTogglePlay,
  onReplay,
  onSeek,
  onStepFrame,
  onToggleMute,
  onToggleWatermark,
  onPlaybackRateChange,
  onSegmentChange,
  onToggleSegmentControls,
}: VideoTimelineProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const safeDuration = Math.max(0.01, duration);
  const playPercent = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));
  const segStartPct = Math.min(100, Math.max(0, (segmentStart / safeDuration) * 100));
  const segEndPct = Math.min(100, Math.max(segStartPct, (segmentEnd / safeDuration) * 100));

  const seekFromClientX = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      onSeek(ratio * duration);
    },
    [duration, onSeek]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    seekFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    seekFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  return (
    <div
      aria-label="Video playback controls"
      className="w-full bg-[#111113] border-t border-[#232328] px-3 sm:px-4 py-2.5 shrink-0 select-none"
    >
      {/* Touch-friendly scrubber timeline */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Video timeline scrubber"
        aria-valuemin={0}
        aria-valuemax={Number(duration.toFixed(2))}
        aria-valuenow={Number(currentTime.toFixed(2))}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") {
            e.preventDefault();
            onSeek(Math.min(duration, currentTime + (e.shiftKey ? 5 : 1)));
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            onSeek(Math.max(0, currentTime - (e.shiftKey ? 5 : 1)));
          }
        }}
        className="relative w-full h-7 flex items-center cursor-pointer touch-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d48f38]"
      >
        {/* Background rail */}
        <div className="w-full h-[3px] bg-[#2a2a31] relative overflow-hidden">
          {/* Active export segment highlight */}
          {showSegmentControls && (
            <div
              className="absolute top-0 bottom-0 bg-[#d48f38]/28"
              style={{
                left: `${segStartPct}%`,
                width: `${Math.max(0, segEndPct - segStartPct)}%`,
              }}
            />
          )}
          {/* Playback progress */}
          <div
            className="absolute top-0 bottom-0 left-0 bg-[#ececef]"
            style={{ width: `${playPercent}%` }}
          />
        </div>

        {/* Segment boundary ticks */}
        {showSegmentControls && (
          <>
            <div
              className="absolute top-1 bottom-1 w-[2px] bg-[#d48f38] pointer-events-none"
              style={{ left: `${segStartPct}%` }}
            />
            <div
              className="absolute top-1 bottom-1 w-[2px] bg-[#d48f38] pointer-events-none"
              style={{ left: `${segEndPct}%` }}
            />
          </>
        )}

        {/* Sharp rectangular playhead */}
        <div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[10px] h-[18px] bg-[#d48f38] border border-[#0b0b0c] rounded-[1px] pointer-events-none"
          style={{ left: `${playPercent}%` }}
        />
      </div>

      {/* Transport row */}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        {/* Left: play/pause/step/replay */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onTogglePlay}
            className="h-9 min-w-[40px] px-2.5 flex items-center justify-center bg-[#ececef] hover:bg-[#ffffff] text-[#111113] rounded-[2px] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d48f38]"
            aria-label={isPlaying ? "Pause video" : "Play video"}
            title={isPlaying ? "Pause (Space)" : "Play (Space)"}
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
            className="h-9 w-9 flex items-center justify-center text-[#9c9ca6] hover:text-[#ececef] hover:bg-[#1e1e23] rounded-[2px] transition-colors"
            aria-label="Previous frame"
            title="Step back (←)"
          >
            <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
          </button>

          <button
            type="button"
            onClick={() => onStepFrame(1)}
            className="h-9 w-9 flex items-center justify-center text-[#9c9ca6] hover:text-[#ececef] hover:bg-[#1e1e23] rounded-[2px] transition-colors"
            aria-label="Next frame"
            title="Step forward (→)"
          >
            <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
          </button>

          <button
            type="button"
            onClick={onReplay}
            className="h-9 w-9 flex items-center justify-center text-[#9c9ca6] hover:text-[#ececef] hover:bg-[#1e1e23] rounded-[2px] transition-colors"
            aria-label="Replay video from start"
            title="Replay"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>

          <div className="ml-2 font-mono text-[11px] tabular-nums text-[#d6d6dc]">
            <span>{formatTimecode(currentTime)}</span>
            <span className="text-[#565660] mx-1">/</span>
            <span className="text-[#8e8e98]">{formatTimecode(duration)}</span>
          </div>
        </div>

        {/* Right: segment trim, audio, speed */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleSegmentControls}
            className={`h-9 px-2.5 flex items-center gap-1.5 text-[11px] rounded-[2px] border transition-colors ${
              showSegmentControls
                ? "border-[#d48f38] bg-[#d48f38]/14 text-[#ececef]"
                : "border-transparent text-[#8e8e98] hover:text-[#ececef] hover:bg-[#1e1e23]"
            }`}
            aria-pressed={showSegmentControls}
            title="Toggle export trim range"
          >
            <Scissors className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">Range</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            className="h-9 w-9 flex items-center justify-center text-[#9c9ca6] hover:text-[#ececef] hover:bg-[#1e1e23] rounded-[2px] transition-colors"
            aria-label={isMuted ? "Unmute audio" : "Mute audio"}
            title={isMuted ? "Unmute (M)" : "Mute (M)"}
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
            className="h-9 px-2 font-mono text-[11px] bg-[#18181c] text-[#d6d6dc] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
          >
            {SPEED_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}×
              </option>
            ))}
          </select>

          <label
            className={`h-9 px-2.5 flex items-center gap-1.5 text-[11px] rounded-[2px] border cursor-pointer transition-colors select-none ${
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
              className="w-3.5 h-3.5 accent-[#d48f38] rounded-[1px]"
            />
            <span>Watermark</span>
          </label>
        </div>
      </div>

      {/* Inline segment trim controls when toggled */}
      {showSegmentControls && (
        <div className="mt-2 pt-2 border-t border-[#1e1e23] flex flex-wrap items-center gap-3 text-[11px] font-mono">
          <div className="flex items-center gap-2">
            <span className="text-[#7a7a85]">IN</span>
            <span className="text-[#d48f38] tabular-nums">{formatTimecode(segmentStart)}</span>
            <button
              type="button"
              onClick={() =>
                onSegmentChange(Math.min(currentTime, Math.max(0, segmentEnd - 0.1)), segmentEnd)
              }
              className="px-2 py-1 text-[10px] font-sans text-[#c6c6ce] bg-[#19191d] hover:bg-[#232329] border border-[#2c2c33] rounded-[2px]"
            >
              Set
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[#7a7a85]">OUT</span>
            <span className="text-[#d48f38] tabular-nums">{formatTimecode(segmentEnd)}</span>
            <button
              type="button"
              onClick={() =>
                onSegmentChange(segmentStart, Math.max(currentTime, segmentStart + 0.1))
              }
              className="px-2 py-1 text-[10px] font-sans text-[#c6c6ce] bg-[#19191d] hover:bg-[#232329] border border-[#2c2c33] rounded-[2px]"
            >
              Set
            </button>
          </div>

          <span className="text-[#6c6c77] tabular-nums">
            ({(segmentEnd - segmentStart).toFixed(1)}s selected)
          </span>

          <button
            type="button"
            onClick={() => onSegmentChange(0, duration)}
            className="ml-auto text-[11px] font-sans text-[#8e8e98] hover:text-[#ececef]"
          >
            Full clip
          </button>
        </div>
      )}
    </div>
  );
}
