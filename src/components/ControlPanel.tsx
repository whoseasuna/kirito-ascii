"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Music,
  RotateCcw,
  Scissors,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  ANIMATION_OPTIONS,
  hasActiveAnimation,
  type AnimationId,
  type AnimationSettings,
} from "@/engine/asciiAnimations";
import { formatTimecode } from "@/engine/mediaLoader";
import { CHARACTER_PRESETS, DEFAULT_SETTINGS, STUDIO_PRESETS } from "@/engine/presets";
import type { AudioAsset, AudioClip } from "@/engine/timelineTypes";
import type { AsciiSettings, CharacterPresetId, ColorMode, CropMode, ViewMode } from "@/engine/types";
import RangeControl from "./ui/RangeControl";

interface ControlPanelProps {
  settings: AsciiSettings;
  activePresetId: string | null;
  hasVideo: boolean;
  videoAudioVolume: number;
  videoAudioMuted: boolean;
  animation: AnimationSettings;
  onAnimationChange: (patch: Partial<AnimationSettings>) => void;
  onPreviewAnimation: () => void;
  audioAssets: AudioAsset[];
  audioClips: AudioClip[];
  hasExtractedVideoAudio: boolean;
  onVideoAudioVolumeChange: (vol: number) => void;
  onToggleVideoAudioMute: () => void;
  onUploadAudioClick: () => void;
  onExtractVideoAudio: () => void;
  onAddAssetToTimeline: (assetId: string) => void;
  onRemoveAudioAsset: (assetId: string) => void;
  onClipVolumeChange: (clipId: string, vol: number) => void;
  onClipMuteToggle: (clipId: string) => void;
  onChange: (patch: Partial<AsciiSettings>) => void;
  onApplyPreset: (presetId: string) => void;
  onResetAll: () => void;
  onResetFraming: () => void;
  isMobile?: boolean;
  viewMode?: ViewMode;
}

type SectionKey = "presets" | "music" | "characters" | "image" | "framing" | "color";

const SECTION_TABS: Array<{ id: SectionKey; label: string; shortLabel: string }> = [
  { id: "color", label: "Basic", shortLabel: "Basic" },
  { id: "music", label: "Music", shortLabel: "Music" },
  { id: "characters", label: "Characters", shortLabel: "Chars" },
  { id: "image", label: "Tone & Image", shortLabel: "Image" },
  { id: "framing", label: "Framing", shortLabel: "Frame" },
  { id: "presets", label: "Presets", shortLabel: "Presets" },
];

export default function ControlPanel({
  settings,
  activePresetId,
  hasVideo,
  videoAudioVolume,
  videoAudioMuted,
  animation,
  onAnimationChange,
  onPreviewAnimation,
  audioAssets,
  audioClips,
  hasExtractedVideoAudio,
  onVideoAudioVolumeChange,
  onToggleVideoAudioMute,
  onUploadAudioClick,
  onExtractVideoAudio,
  onAddAssetToTimeline,
  onRemoveAudioAsset,
  onClipVolumeChange,
  onClipMuteToggle,
  onChange,
  onApplyPreset,
  onResetAll,
  onResetFraming,
  isMobile = false,
  viewMode,
}: ControlPanelProps) {
  const [mobileTab, setMobileTab] = useState<SectionKey>("color");
  const prevViewModeRef = useRef<ViewMode | undefined>(viewMode);

  // On mobile, automatically select the Music tab whenever the user enters Edit view
  useEffect(() => {
    if (isMobile && viewMode === "edit" && prevViewModeRef.current !== "edit") {
      queueMicrotask(() => setMobileTab("music"));
    }
    prevViewModeRef.current = viewMode;
  }, [isMobile, viewMode]);
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    presets: true,
    music: true,
    characters: true,
    image: true,
    framing: false,
    color: true,
  });

  const toggleSection = (key: SectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderPresets = () => (
    <div className="grid grid-cols-2 gap-1.5">
      {STUDIO_PRESETS.map((preset) => {
        const active = activePresetId === preset.id;
        return (
          <button
            key={preset.id}
            type="button"
            onClick={() => onApplyPreset(preset.id)}
            title={preset.description}
            className={`min-h-[34px] px-2.5 py-1.5 text-left text-[11px] rounded-[2px] border transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d48f38] ${
              active
                ? "bg-[#d48f38]/14 border-[#d48f38] text-[#ececef]"
                : "bg-transparent border-[#26262c] text-[#a6a6b0] hover:border-[#3c3c44] hover:text-[#ececef]"
            }`}
          >
            {preset.label}
          </button>
        );
      })}
    </div>
  );

  const renderMusic = () => {
    const customAssets = audioAssets.filter((a) => !a.isExtractedFromVideo);
    return (
      <div className="space-y-3.5">
        {/* Video original audio */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] tracking-[0.02em] text-[#b4b4bd]">Video audio</span>
            <button
              type="button"
              disabled={!hasVideo}
              onClick={onToggleVideoAudioMute}
              className={`h-7 px-2 flex items-center gap-1 text-[10px] font-mono uppercase rounded-[2px] border transition-colors disabled:opacity-35 ${
                videoAudioMuted
                  ? "border-[#d48f38] bg-[#d48f38]/14 text-[#d48f38]"
                  : "border-[#2c2c33] text-[#9c9ca6] hover:text-[#ececef]"
              }`}
              aria-pressed={videoAudioMuted}
            >
              {videoAudioMuted ? (
                <>
                  <VolumeX className="w-3 h-3" strokeWidth={1.75} />
                  Muted
                </>
              ) : (
                <>
                  <Volume2 className="w-3 h-3" strokeWidth={1.75} />
                  On
                </>
              )}
            </button>
          </div>

          <RangeControl
            label="Master volume"
            value={Math.round(videoAudioVolume * 100)}
            min={0}
            max={100}
            step={1}
            unit="%"
            disabled={!hasVideo || videoAudioMuted}
            defaultValue={100}
            onChange={(val) => onVideoAudioVolumeChange(val / 100)}
          />

          {hasVideo && (
            <button
              type="button"
              onClick={onExtractVideoAudio}
              disabled={hasExtractedVideoAudio}
              className="w-full h-8 px-2.5 flex items-center justify-center gap-1.5 text-[11px] text-[#c6c6ce] bg-[#19191d] hover:bg-[#232329] disabled:opacity-45 border border-[#2c2c33] rounded-[2px] transition-colors"
            >
              <Scissors className="w-3 h-3 text-[#d48f38]" strokeWidth={1.75} />
              {hasExtractedVideoAudio ? "Audio extracted to timeline" : "Extract audio to timeline"}
            </button>
          )}
        </div>

        {/* Upload custom music */}
        <div className="pt-3 border-t border-[#1e1e23] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] tracking-[0.02em] text-[#b4b4bd]">Custom audio</span>
            <span className="font-mono text-[10px] text-[#6c6c77]">Local only</span>
          </div>

          <button
            type="button"
            onClick={onUploadAudioClick}
            className="w-full h-9 px-3 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[#ececef] bg-[#1b1b20] hover:bg-[#25252c] border border-[#2f2f37] rounded-[2px] transition-colors"
          >
            <Upload className="w-3.5 h-3.5 text-[#d48f38]" strokeWidth={1.75} />
            Upload music / audio
          </button>

          {customAssets.length === 0 ? (
            <p className="text-[11px] text-[#6c6c77] leading-relaxed">
              Add MP3, WAV, M4A, or OGG to replace or layer over the video&apos;s soundtrack. Plays
              and exports locally.
            </p>
          ) : (
            <div className="space-y-2">
              {customAssets.map((asset) => {
                const linkedClip = audioClips.find((c) => c.assetId === asset.id);
                return (
                  <div
                    key={asset.id}
                    className="py-2 px-2.5 bg-[#101012] border border-[#26262c] rounded-[2px] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Music className="w-3 h-3 text-[#d48f38] shrink-0" strokeWidth={1.75} />
                        <span
                          className="text-[11px] text-[#dcdce2] truncate"
                          title={asset.name}
                        >
                          {asset.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveAudioAsset(asset.id)}
                        className="h-6 w-6 flex items-center justify-center text-[#7a7a85] hover:text-[#d15858] rounded-[2px] shrink-0"
                        aria-label={`Remove ${asset.name}`}
                      >
                        <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[#7a7a85]">
                      <span>{formatTimecode(asset.duration)}</span>
                      <div className="flex items-center gap-1.5">
                        {linkedClip && (
                          <button
                            type="button"
                            onClick={() => onClipMuteToggle(linkedClip.id)}
                            className={`px-1.5 py-0.5 rounded-[2px] border text-[10px] ${
                              linkedClip.muted
                                ? "border-[#d48f38] text-[#d48f38]"
                                : "border-[#2c2c33] text-[#9c9ca6] hover:text-[#ececef]"
                            }`}
                          >
                            {linkedClip.muted ? "Muted" : "Mute"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onAddAssetToTimeline(asset.id)}
                          className="px-1.5 py-0.5 rounded-[2px] border border-[#2c2c33] text-[#c6c6ce] hover:border-[#d48f38]"
                          title="Add another copy of this clip to the timeline"
                        >
                          + Clip
                        </button>
                      </div>
                    </div>

                    {linkedClip && (
                      <RangeControl
                        label="Volume"
                        value={Math.round(linkedClip.volume * 100)}
                        min={0}
                        max={100}
                        step={1}
                        unit="%"
                        disabled={linkedClip.muted}
                        defaultValue={100}
                        onChange={(val) => onClipVolumeChange(linkedClip.id, val / 100)}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderCharacters = () => (
    <div className="space-y-3.5">
      <div>
        <label
          htmlFor={isMobile ? "char-preset-m" : "char-preset-d"}
          className="block text-[11px] tracking-[0.02em] text-[#b4b4bd] mb-1.5"
        >
          Character ramp
        </label>
        <select
          id={isMobile ? "char-preset-m" : "char-preset-d"}
          value={settings.characterPreset}
          onChange={(e) => {
            const id = e.target.value as CharacterPresetId;
            const found = CHARACTER_PRESETS.find((p) => p.id === id);
            onChange({
              characterPreset: id,
              ...(found && id !== "custom" ? { customRamp: found.ramp } : {}),
            });
          }}
          className="w-full h-9 px-2.5 text-[12px] bg-[#1a1a1e] text-[#ececef] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
        >
          {CHARACTER_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label} — {p.ramp.length} glyphs
            </option>
          ))}
        </select>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <label
            htmlFor={isMobile ? "custom-ramp-m" : "custom-ramp-d"}
            className="text-[11px] tracking-[0.02em] text-[#b4b4bd]"
          >
            Sequence (dark → light)
          </label>
          <span className="font-mono text-[10px] text-[#6c6c77]">
            {Array.from(
              settings.characterPreset === "custom"
                ? settings.customRamp
                : (CHARACTER_PRESETS.find((p) => p.id === settings.characterPreset)?.ramp ?? "")
            ).length}{" "}
            chars
          </span>
        </div>
        <input
          id={isMobile ? "custom-ramp-m" : "custom-ramp-d"}
          type="text"
          value={
            settings.characterPreset === "custom"
              ? settings.customRamp
              : (CHARACTER_PRESETS.find((p) => p.id === settings.characterPreset)?.ramp ?? "")
          }
          onChange={(e) =>
            onChange({
              characterPreset: "custom",
              customRamp: e.target.value,
            })
          }
          placeholder=" .:-=+*#%@"
          spellCheck={false}
          autoComplete="off"
          className="w-full h-9 px-2.5 font-mono text-[12px] bg-[#101012] text-[#ececef] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
        />
      </div>

      <RangeControl
        label="Output width"
        value={settings.cols}
        min={24}
        max={300}
        step={2}
        unit=" cols"
        defaultValue={DEFAULT_SETTINGS.cols}
        onChange={(cols) => onChange({ cols })}
      />

      <div className="flex items-center justify-between py-0.5">
        <label className="flex items-center gap-2 text-[11px] text-[#b4b4bd] cursor-pointer min-h-[28px]">
          <input
            type="checkbox"
            checked={settings.autoHeight}
            onChange={(e) =>
              onChange({ autoHeight: e.target.checked, aspectLock: e.target.checked })
            }
            className="w-3.5 h-3.5 accent-[#d48f38] rounded-[1px]"
          />
          Auto height (match aspect)
        </label>
      </div>

      {!settings.autoHeight && (
        <RangeControl
          label="Output height"
          value={settings.rows}
          min={12}
          max={200}
          step={2}
          unit=" rows"
          defaultValue={DEFAULT_SETTINGS.rows}
          onChange={(rows) => onChange({ rows })}
        />
      )}

      <RangeControl
        label="Character density"
        value={settings.density}
        min={0.5}
        max={1.5}
        step={0.05}
        formatValue={(v) => `${Math.round(v * 100)}%`}
        defaultValue={DEFAULT_SETTINGS.density}
        onChange={(density) => onChange({ density })}
      />

      <RangeControl
        label="Glyph scale"
        value={settings.fontSizeScale}
        min={0.75}
        max={1.35}
        step={0.02}
        formatValue={(v) => `${Math.round(v * 100)}%`}
        defaultValue={DEFAULT_SETTINGS.fontSizeScale}
        onChange={(fontSizeScale) => onChange({ fontSizeScale })}
      />
    </div>
  );

  const renderImage = () => (
    <div className="space-y-3">
      <RangeControl
        label="Brightness"
        value={settings.brightness}
        min={-100}
        max={100}
        step={1}
        formatValue={(v) => (v > 0 ? `+${v}` : `${v}`)}
        defaultValue={DEFAULT_SETTINGS.brightness}
        onChange={(brightness) => onChange({ brightness })}
      />

      <RangeControl
        label="Contrast"
        value={settings.contrast}
        min={-100}
        max={100}
        step={1}
        formatValue={(v) => (v > 0 ? `+${v}` : `${v}`)}
        defaultValue={DEFAULT_SETTINGS.contrast}
        onChange={(contrast) => onChange({ contrast })}
      />

      <RangeControl
        label="Gamma"
        value={settings.gamma}
        min={0.3}
        max={2.6}
        step={0.05}
        formatValue={(v) => v.toFixed(2)}
        defaultValue={DEFAULT_SETTINGS.gamma}
        onChange={(gamma) => onChange({ gamma })}
      />

      <RangeControl
        label="Sharpness"
        value={settings.sharpness}
        min={0}
        max={100}
        step={1}
        unit="%"
        defaultValue={DEFAULT_SETTINGS.sharpness}
        onChange={(sharpness) => onChange({ sharpness })}
      />

      <div className="pt-1 flex items-center justify-between">
        <label className="flex items-center gap-2 text-[11px] text-[#b4b4bd] cursor-pointer min-h-[32px]">
          <input
            type="checkbox"
            checked={settings.invert}
            onChange={(e) => onChange({ invert: e.target.checked })}
            className="w-3.5 h-3.5 accent-[#d48f38] rounded-[1px]"
          />
          Invert luminance ramp
        </label>
      </div>
    </div>
  );

  const renderFraming = () => (
    <div className="space-y-3">
      <div>
        <span className="block text-[11px] tracking-[0.02em] text-[#b4b4bd] mb-1.5">
          Crop mode
        </span>
        <div className="grid grid-cols-3 border border-[#2c2c33] rounded-[2px] overflow-hidden">
          {(
            [
              { id: "fit", label: "Fit" },
              { id: "fill", label: "Fill" },
              { id: "free", label: "Free" },
            ] as Array<{ id: CropMode; label: string }>
          ).map((item, idx) => {
            const active = settings.cropMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChange({ cropMode: item.id })}
                className={`h-8 text-[11px] transition-colors ${
                  idx > 0 ? "border-l border-[#2c2c33]" : ""
                } ${
                  active
                    ? "bg-[#d48f38]/18 text-[#ececef] font-medium"
                    : "bg-transparent text-[#8e8e98] hover:text-[#d6d6dc]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <RangeControl
        label="Zoom"
        value={settings.zoom}
        min={1}
        max={4}
        step={0.05}
        formatValue={(v) => `${v.toFixed(2)}×`}
        defaultValue={DEFAULT_SETTINGS.zoom}
        onChange={(zoom) => onChange({ zoom })}
      />

      <RangeControl
        label="Horizontal pan"
        value={settings.panX}
        min={-1}
        max={1}
        step={0.02}
        disabled={settings.zoom <= 1.01}
        formatValue={(v) => `${Math.round(v * 100)}%`}
        defaultValue={DEFAULT_SETTINGS.panX}
        onChange={(panX) => onChange({ panX })}
      />

      <RangeControl
        label="Vertical pan"
        value={settings.panY}
        min={-1}
        max={1}
        step={0.02}
        disabled={settings.zoom <= 1.01}
        formatValue={(v) => `${Math.round(v * 100)}%`}
        defaultValue={DEFAULT_SETTINGS.panY}
        onChange={(panY) => onChange({ panY })}
      />

      <button
        type="button"
        onClick={onResetFraming}
        className="w-full h-8 text-[11px] text-[#9c9ca6] hover:text-[#ececef] border border-[#2c2c33] hover:border-[#3c3c44] rounded-[2px] transition-colors"
      >
        Reset framing
      </button>
    </div>
  );

  const renderColor = () => (
    <div className="space-y-3.5">
      <div>
        <span className="block text-[11px] tracking-[0.02em] text-[#b4b4bd] mb-1.5">
          Output mode
        </span>
        <div className="grid grid-cols-3 border border-[#2c2c33] rounded-[2px] overflow-hidden">
          {(
            [
              { id: "monochrome", label: "Mono" },
              { id: "grayscale", label: "Gray" },
              { id: "color", label: "Color" },
            ] as Array<{ id: ColorMode; label: string }>
          ).map((item, idx) => {
            const active = settings.colorMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChange({ colorMode: item.id })}
                className={`h-8 text-[11px] transition-colors ${
                  idx > 0 ? "border-l border-[#2c2c33]" : ""
                } ${
                  active
                    ? "bg-[#d48f38]/18 text-[#ececef] font-medium"
                    : "bg-transparent text-[#8e8e98] hover:text-[#d6d6dc]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {settings.colorMode === "monochrome" && (
        <div className="flex items-center justify-between gap-3 py-0.5">
          <span className="text-[11px] text-[#b4b4bd]">Foreground</span>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-[#8e8e98] uppercase">
              {settings.foregroundColor}
            </span>
            <input
              type="color"
              className="studio-color"
              aria-label="Foreground glyph color"
              value={settings.foregroundColor}
              onChange={(e) => onChange({ foregroundColor: e.target.value })}
            />
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 py-0.5">
        <span className="text-[11px] text-[#b4b4bd]">Background</span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-[#8e8e98] uppercase">
            {settings.backgroundColor}
          </span>
          <input
            type="color"
            className="studio-color"
            aria-label="Background canvas color"
            value={settings.backgroundColor}
            onChange={(e) => onChange({ backgroundColor: e.target.value })}
          />
        </div>
      </div>

      {settings.colorMode === "color" && (
        <RangeControl
          label="Saturation"
          value={settings.saturation}
          min={0}
          max={200}
          step={2}
          unit="%"
          defaultValue={DEFAULT_SETTINGS.saturation}
          onChange={(saturation) => onChange({ saturation })}
        />
      )}

      {/* Animation Section (Intro & Outro) */}
      <div className="pt-3.5 border-t border-[#232328] space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium tracking-[0.06em] uppercase text-[#a6a6b0]">
            Animation
          </span>
          {hasActiveAnimation(animation) && (
            <button
              type="button"
              onClick={onPreviewAnimation}
              className="h-6 px-2 text-[10px] font-mono text-[#d48f38] hover:bg-[#212126] border border-[#4f3a1c] rounded-[2px] transition-colors"
            >
              Preview
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          <div>
            <label
              htmlFor={isMobile ? "anim-intro-m" : "anim-intro-d"}
              className="block text-[11px] tracking-[0.02em] text-[#b4b4bd] mb-1"
            >
              Intro
            </label>
            <select
              id={isMobile ? "anim-intro-m" : "anim-intro-d"}
              value={animation.intro}
              onChange={(e) => onAnimationChange({ intro: e.target.value as AnimationId })}
              className="w-full h-9 px-2.5 text-[12px] bg-[#1a1a1e] text-[#ececef] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
            >
              {ANIMATION_OPTIONS.map((opt, idx) => (
                <option key={opt.id} value={opt.id}>
                  {idx}. {opt.label}
                </option>
              ))}
            </select>
          </div>

          {animation.intro !== "none" && (
            <RangeControl
              label="Intro duration"
              value={animation.introDuration}
              min={0.5}
              max={4.0}
              step={0.1}
              formatValue={(v) => `${v.toFixed(1)}s`}
              defaultValue={1.8}
              onChange={(introDuration) => onAnimationChange({ introDuration })}
            />
          )}

          <div>
            <label
              htmlFor={isMobile ? "anim-outro-m" : "anim-outro-d"}
              className="block text-[11px] tracking-[0.02em] text-[#b4b4bd] mb-1"
            >
              Outro
            </label>
            <select
              id={isMobile ? "anim-outro-m" : "anim-outro-d"}
              value={animation.outro}
              onChange={(e) => onAnimationChange({ outro: e.target.value as AnimationId })}
              className="w-full h-9 px-2.5 text-[12px] bg-[#1a1a1e] text-[#ececef] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
            >
              {ANIMATION_OPTIONS.map((opt, idx) => (
                <option key={opt.id} value={opt.id}>
                  {idx}. {opt.label}
                </option>
              ))}
            </select>
          </div>

          {animation.outro !== "none" && (
            <RangeControl
              label="Outro duration"
              value={animation.outroDuration}
              min={0.5}
              max={4.0}
              step={0.1}
              formatValue={(v) => `${v.toFixed(1)}s`}
              defaultValue={1.5}
              onChange={(outroDuration) => onAnimationChange({ outroDuration })}
            />
          )}

          {hasActiveAnimation(animation) && (
            <p className="text-[10px] leading-relaxed font-mono text-[#d48f38]/90">
              {hasVideo
                ? "Plays inside video duration — audio stays synced and preserved."
                : "Plays on timeline — ready to export via Export → Video."}
            </p>
          )}
        </div>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <section
        aria-label="ASCII adjustment controls"
        className="w-full bg-[#121214] border-t border-[#232328]"
        style={{ paddingBottom: "calc(var(--safe-bottom) + 12px)" }}
      >
        <div className="flex items-center border-b border-[#232328] overflow-x-auto px-2">
          {SECTION_TABS.map((tab) => {
            const active = mobileTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMobileTab(tab.id)}
                className={`relative shrink-0 h-11 px-3 text-[12px] tracking-[0.02em] transition-colors whitespace-nowrap ${
                  active ? "text-[#ececef] font-medium" : "text-[#7a7a85]"
                }`}
              >
                {tab.shortLabel}
                {active && (
                  <span
                    className="absolute left-2 right-2 bottom-0 h-[2px] bg-[#d48f38]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onResetAll}
            className="ml-auto shrink-0 h-11 px-3 flex items-center gap-1 text-[11px] text-[#7a7a85] hover:text-[#ececef]"
            aria-label="Reset all adjustments"
          >
            <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
            Reset
          </button>
        </div>

        <div className="px-4 py-4">
          {mobileTab === "presets" && renderPresets()}
          {mobileTab === "music" && renderMusic()}
          {mobileTab === "characters" && renderCharacters()}
          {mobileTab === "image" && renderImage()}
          {mobileTab === "framing" && renderFraming()}
          {mobileTab === "color" && renderColor()}
        </div>
      </section>
    );
  }

  const renderSection = (key: SectionKey, title: string, content: React.ReactNode) => {
    const isOpen = openSections[key];
    return (
      <div className="border-b border-[#232328]">
        <button
          type="button"
          onClick={() => toggleSection(key)}
          aria-expanded={isOpen}
          className="w-full h-10 px-4 flex items-center justify-between text-[11px] font-medium tracking-[0.06em] uppercase text-[#a6a6b0] hover:text-[#ececef] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-inset focus-visible:outline-[#d48f38]"
        >
          <span>{title}</span>
          {isOpen ? (
            <ChevronDown className="w-3.5 h-3.5 text-[#6c6c77]" strokeWidth={1.75} />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[#6c6c77]" strokeWidth={1.75} />
          )}
        </button>
        {isOpen && <div className="px-4 pb-4 pt-1">{content}</div>}
      </div>
    );
  };

  return (
    <aside
      aria-label="ASCII adjustment controls"
      className="w-[300px] xl:w-[316px] shrink-0 bg-[#121214] border-l border-[#232328] flex flex-col min-h-0"
    >
      <div className="h-10 px-4 border-b border-[#232328] flex items-center justify-between shrink-0">
        <span className="text-[11px] font-medium tracking-[0.08em] uppercase text-[#8e8e98]">
          Adjustments
        </span>
        <button
          type="button"
          onClick={onResetAll}
          className="flex items-center gap-1 text-[11px] text-[#7a7a85] hover:text-[#ececef] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d48f38] px-1.5 py-1 rounded-[2px]"
          title="Reset all parameters to default"
        >
          <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
          Reset
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain">
        {renderSection("color", "Basic", renderColor())}
        {renderSection("music", "Music", renderMusic())}
        {renderSection("characters", "Characters", renderCharacters())}
        {renderSection("image", "Image & Tone", renderImage())}
        {renderSection("framing", "Framing & Crop", renderFraming())}
        {renderSection("presets", "Presets", renderPresets())}
      </div>
    </aside>
  );
}
