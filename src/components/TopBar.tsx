"use client";

import React from "react";
import { Download, Link2, SlidersHorizontal, Trash2, Type, Upload } from "lucide-react";
import { formatBytes } from "@/engine/mediaLoader";
import type { LoadedMedia, MediaKind } from "@/engine/types";

interface TopBarProps {
  mode: MediaKind;
  media: LoadedMedia | null;
  onModeChange: (mode: MediaKind) => void;
  onImportClick: (acceptMode?: MediaKind) => void;
  onRemoveMedia: () => void;
  onOpenExport: () => void;
  onOpenShare: () => void;
  onOpenTextAscii: () => void;
  onOpenSettings: () => void;
}

export default function TopBar({
  mode,
  media,
  onModeChange,
  onImportClick,
  onRemoveMedia,
  onOpenExport,
  onOpenShare,
  onOpenTextAscii,
  onOpenSettings,
}: TopBarProps) {
  return (
    <header
      className="w-full bg-[#111113] border-b border-[#232328] shrink-0"
      style={{
        paddingTop: "var(--safe-top)",
        paddingLeft: "var(--safe-left)",
        paddingRight: "var(--safe-right)",
      }}
    >
      <div className="h-12 px-2 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-4 min-w-0">
        {/* Left: Wordmark + Mode underline tabs */}
        <div className="flex items-center gap-2 sm:gap-6 min-w-0">
          <div className="flex items-center gap-2 shrink-0 select-none">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.png"
              alt="KiritoASCII logo"
              width={22}
              height={22}
              className="w-[22px] h-[22px] object-cover shrink-0 rounded-full"
            />
            <span className="font-[family-name:var(--font-doto)] text-[14px] sm:text-[16px] font-bold tracking-[0.06em] uppercase text-[#ececef] whitespace-nowrap leading-none">
              Kirito<span className="text-[#d48f38]">ASCII</span>
            </span>
            <span className="hidden md:inline font-mono text-[9px] text-[#6c6c77] whitespace-nowrap">
              by @Whosekirito
            </span>
          </div>

          <div className="h-4 w-px bg-[#26262c] hidden sm:block" aria-hidden="true" />

          <nav aria-label="Media mode" className="flex items-center h-12">
            {(["image", "video"] as MediaKind[]).map((m) => {
              const active = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => onModeChange(m)}
                  aria-current={active ? "page" : undefined}
                  className={`relative h-12 px-2 sm:px-3 text-[12px] tracking-[0.02em] sm:tracking-[0.03em] capitalize transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d48f38] ${
                    active ? "text-[#ececef]" : "text-[#7a7a85] hover:text-[#c6c6ce]"
                  }`}
                >
                  {m}
                  {active && (
                    <span
                      className="absolute left-2 right-2 bottom-0 h-[2px] bg-[#d48f38]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Center: Loaded media filename (desktop/tablet) */}
        <div className="hidden lg:flex items-center gap-2 min-w-0 max-w-[360px] text-[11px] font-mono text-[#8e8e98]">
          {media ? (
            <>
              <span className="truncate text-[#d6d6dc]" title={media.name}>
                {media.name}
              </span>
              <span className="text-[#4a4a54] shrink-0">·</span>
              <span className="shrink-0 tabular-nums">
                {media.width}×{media.height}
              </span>
              <span className="text-[#4a4a54] shrink-0">·</span>
              <span className="shrink-0 tabular-nums">{formatBytes(media.sizeBytes)}</span>
            </>
          ) : (
            <span className="text-[#62626c]">Local workspace · No file loaded</span>
          )}
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onImportClick(mode)}
            className="h-8 w-8 sm:w-auto sm:px-3 flex items-center justify-center gap-1.5 text-[12px] text-[#d6d6dc] bg-[#19191d] hover:bg-[#232329] border border-[#2c2c33] rounded-[2px] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d48f38]"
            aria-label={media ? "Replace media file" : "Import media file"}
            title={media ? "Replace media" : "Import media"}
          >
            <Upload className="w-3.5 h-3.5 text-[#a0a0aa]" strokeWidth={1.75} />
            <span className="hidden sm:inline">{media ? "Replace" : "Import"}</span>
          </button>

          {media && (
            <button
              type="button"
              onClick={onRemoveMedia}
              className="h-8 w-8 flex items-center justify-center text-[#8e8e98] hover:text-[#d15858] hover:bg-[#1e1a1a] border border-transparent hover:border-[#3c2626] rounded-[2px] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d48f38]"
              aria-label="Remove current media"
              title="Remove media"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenTextAscii}
            className="h-8 w-8 min-[400px]:w-auto min-[400px]:px-3 flex items-center justify-center gap-1.5 text-[12px] bg-[#19191d] hover:bg-[#232329] text-[#c6c6ce] border border-[#2c2c33] rounded-[2px] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d48f38] cursor-pointer"
            aria-label="Create name or message ASCII text"
            title="Text / Name ASCII — Happy Birthday, I Love You, your name…"
          >
            <Type className="w-3.5 h-3.5" strokeWidth={2} />
            <span className="hidden min-[400px]:inline">Text</span>
          </button>

          <button
            type="button"
            onClick={onOpenShare}
            disabled={!media}
            className="h-8 w-8 min-[400px]:w-auto min-[400px]:px-3 flex items-center justify-center gap-1.5 text-[12px] font-semibold bg-[#d48f38] hover:bg-[#e4a14d] disabled:bg-[#222227] disabled:text-[#5c5c66] text-[#111113] rounded-[2px] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#ececef] cursor-pointer disabled:cursor-not-allowed"
            aria-label="Share your ASCII creation with a link"
            title="Share link — anyone can open it, no download needed"
          >
            <Link2 className="w-3.5 h-3.5" strokeWidth={2.25} />
            <span className="hidden min-[400px]:inline">Share link</span>
          </button>

          <button
            type="button"
            onClick={onOpenExport}
            disabled={!media}
            className="h-8 w-8 min-[400px]:w-auto min-[400px]:px-3 flex items-center justify-center gap-1.5 text-[12px] bg-[#19191d] hover:bg-[#232329] disabled:bg-[#19191d] disabled:text-[#5c5c66] text-[#c6c6ce] border border-[#2c2c33] rounded-[2px] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d48f38] cursor-pointer disabled:cursor-not-allowed"
            aria-label="Export ASCII output"
            title="Download PNG, TXT or video file"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={2} />
            <span className="hidden min-[400px]:inline">Export</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="h-8 w-8 flex items-center justify-center text-[#9c9ca6] hover:text-[#ececef] hover:bg-[#1d1d22] rounded-[2px] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d48f38]"
            aria-label="Studio settings and privacy info"
            title="Settings"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Compact mobile filename strip when media is loaded */}
      {media && (
        <div className="lg:hidden px-3 py-1.5 border-t border-[#1d1d22] flex items-center justify-between gap-2 text-[10px] font-mono text-[#8e8e98] min-w-0">
          <span className="truncate text-[#c6c6ce]">{media.name}</span>
          <span className="shrink-0 tabular-nums">
            {media.width}×{media.height} · {formatBytes(media.sizeBytes)}
          </span>
        </div>
      )}
    </header>
  );
}
