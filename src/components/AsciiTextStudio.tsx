"use client";

import React, { useCallback, useMemo, useState } from "react";
import { Check, Copy, Download, FileText, Image as ImageIcon, Link2, Type, X } from "lucide-react";
import {
  ASCII_CHAR_STYLES,
  ASCII_TEXT_PRESETS,
  asciiTextFileSlug,
  encodeTextSharePayload,
  renderAsciiText,
  suggestedFontSize,
  type AsciiCharStyleId,
  type AsciiTextSharePayload,
} from "@/engine/asciiText";
import { triggerBlobDownload } from "@/engine/exportEngine";
import { renderWatermarkOnCanvas } from "@/engine/textRenderer";

interface AsciiTextStudioProps {
  open: boolean;
  /** Prefilled design when opened from a shared ?t= link. */
  initial?: AsciiTextSharePayload | null;
  onClose: () => void;
}

const TEXT_COLORS: Array<{ id: string; label: string; hex: string }> = [
  { id: "amber", label: "Amber", hex: "#d48f38" },
  { id: "white", label: "White", hex: "#ececef" },
  { id: "green", label: "Green", hex: "#5ea372" },
  { id: "pink", label: "Pink", hex: "#e06c9f" },
  { id: "cyan", label: "Cyan", hex: "#6cb8e0" },
  { id: "violet", label: "Violet", hex: "#a78bfa" },
];

export default function AsciiTextStudio({ open, initial, onClose }: AsciiTextStudioProps) {
  // This dialog is mounted fresh on every open (conditional render in
  // StudioApp), so lazy initializers prefill it from a shared ?t= link.
  const [text, setText] = useState<string>(() => initial?.t ?? ASCII_TEXT_PRESETS[0]!.text);
  const [styleId, setStyleId] = useState<AsciiCharStyleId>(() => initial?.s ?? "block");
  const [customChars, setCustomChars] = useState<string>(() => initial?.c ?? "@#%*");
  const [border, setBorder] = useState<boolean>(() => initial?.b === 1);
  const [colorHex, setColorHex] = useState<string>(() => initial?.col ?? "#d48f38");
  const [activePresetId, setActivePresetId] = useState<string | null>(() =>
    initial ? null : ASCII_TEXT_PRESETS[0]!.id
  );
  const [copiedKind, setCopiedKind] = useState<"ascii" | "link" | null>(null);
  void open;

  const art = useMemo(
    () => renderAsciiText(text, { styleId, customChars, border }),
    [text, styleId, customChars, border]
  );
  const fontSize = useMemo(() => suggestedFontSize(art), [art]);
  const hasText = text.trim().length > 0;

  const markCopied = useCallback((kind: "ascii" | "link") => {
    setCopiedKind(kind);
    window.setTimeout(() => setCopiedKind(null), 1800);
  }, []);

  const handleCopyAscii = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(art);
      markCopied("ascii");
    } catch {
      // Clipboard blocked — user can use Download TXT instead.
    }
  }, [art, markCopied]);

  const handleDownloadTxt = useCallback(() => {
    const blob = new Blob([`${art}\n\nKiritoASCII by @Whosekirito\n`], {
      type: "text/plain;charset=utf-8",
    });
    triggerBlobDownload(blob, `${asciiTextFileSlug(text)}.txt`);
  }, [art, text]);

  const handleDownloadPng = useCallback(async () => {
    const lines = art.split("\n");
    const widthChars = Math.max(1, ...lines.map((l) => l.length));
    const scale = 3;
    const fontSizePx = 30 * scale;
    const lineHeight = fontSizePx * 1.15;
    const pad = 36 * scale;

    const measurer = document.createElement("canvas").getContext("2d");
    if (!measurer) return;
    measurer.font = `600 ${fontSizePx}px "IBM Plex Mono", ui-monospace, monospace`;
    const charW = measurer.measureText("M").width || fontSizePx * 0.6;

    const width = Math.ceil(pad * 2 + charW * widthChars);
    const height = Math.ceil(pad * 2 + lineHeight * lines.length);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#0b0b0c";
    ctx.fillRect(0, 0, width, height);
    ctx.font = `600 ${fontSizePx}px "IBM Plex Mono", ui-monospace, monospace`;
    ctx.fillStyle = colorHex;
    ctx.textBaseline = "top";
    lines.forEach((line, i) => {
      ctx.fillText(line, pad, pad + i * lineHeight);
    });
    // Always-on creator watermark (@Whosekirito), same as photo/video exports.
    renderWatermarkOnCanvas(ctx, width, height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (blob) triggerBlobDownload(blob, `${asciiTextFileSlug(text)}.png`);
  }, [art, text, colorHex]);

  const shareLink = useCallback(() => {
    const payload: AsciiTextSharePayload = {
      t: text,
      s: styleId,
      ...(styleId === "custom" ? { c: customChars } : {}),
      ...(border ? { b: 1 as const } : {}),
      col: colorHex,
    };
    return `${window.location.origin}/?t=${encodeTextSharePayload(payload)}`;
  }, [text, styleId, customChars, border, colorHex]);

  const handleCopyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(shareLink());
      markCopied("link");
    } catch {
      // Ignore; link is also visible in the address bar pattern /?t=…
    }
  }, [shareLink, markCopied]);

  const handleNativeShare = useCallback(async () => {
    const url = shareLink();
    const message = text.replace(/\n/g, " ").trim() || "my ASCII design";
    try {
      if (navigator.share) {
        await navigator.share({
          title: "KiritoASCII by @Whosekirito",
          text: `"${message}" as ASCII art — open it here: ${url}`,
          url,
        });
      } else {
        await navigator.clipboard.writeText(url);
        markCopied("link");
      }
    } catch {
      // Share sheet dismissed.
    }
  }, [shareLink, text, markCopied]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Text and name ASCII studio"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#060607]/85 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[760px] max-h-[94dvh] overflow-y-auto bg-[#121214] border border-[#2c2c33] sm:rounded-[4px] shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#232328] flex items-center justify-between gap-3 sticky top-0 bg-[#121214] z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <Type className="w-4 h-4 text-[#d48f38] shrink-0" strokeWidth={2} />
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold text-[#ececef] leading-tight">
                Text / Name ASCII
              </h2>
              <p className="text-[11px] text-[#7a7a85] truncate">
                Pick a message or type any name — then copy, download or share it
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 flex items-center justify-center text-[#9c9ca6] hover:text-[#ececef] hover:bg-[#1d1d22] rounded-[2px] shrink-0"
            aria-label="Close text ASCII studio"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-5">
          {/* Presets */}
          <div>
            <span className="block text-[11px] font-medium tracking-[0.05em] uppercase text-[#8e8e98] mb-2">
              Ready-made messages
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ASCII_TEXT_PRESETS.map((preset) => {
                const active = activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setText(preset.text);
                      setActivePresetId(preset.id);
                    }}
                    className={`h-8 px-3 text-[12px] rounded-[2px] border transition-colors ${
                      active
                        ? "border-[#d48f38] bg-[#d48f38]/16 text-[#ececef] font-medium"
                        : "border-[#2c2c33] bg-[#19191d] hover:bg-[#232329] text-[#c6c6ce]"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom text */}
          <div>
            <label
              htmlFor="ascii-text-input"
              className="block text-[11px] font-medium tracking-[0.05em] uppercase text-[#8e8e98] mb-1.5"
            >
              Your name / message
            </label>
            <textarea
              id="ascii-text-input"
              value={text}
              onChange={(e) => {
                setText(e.target.value.slice(0, 400));
                setActivePresetId(null);
              }}
              rows={2}
              placeholder={"Type a name or message…\ne.g. HAPPY BIRTHDAY"}
              className="w-full px-3 py-2.5 text-[14px] text-[#ececef] bg-[#0b0b0c] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38] resize-y"
            />
            <p className="mt-1 text-[11px] text-[#6c6c77]">
              Letters, numbers and ♥ ★ ! ? work. Press Enter for a second line.
            </p>
          </div>

          {/* Character style */}
          <div>
            <span className="block text-[11px] font-medium tracking-[0.05em] uppercase text-[#8e8e98] mb-2">
              ASCII characters
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ASCII_CHAR_STYLES.map((style) => {
                const active = styleId === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => setStyleId(style.id)}
                    className={`h-9 px-3 flex items-center gap-2 text-[12px] rounded-[2px] border transition-colors ${
                      active
                        ? "border-[#d48f38] bg-[#d48f38]/16 text-[#ececef] font-medium"
                        : "border-[#2c2c33] bg-[#19191d] hover:bg-[#232329] text-[#c6c6ce]"
                    }`}
                  >
                    <span className="font-mono text-[13px] leading-none">{style.sample}</span>
                    <span>{style.label}</span>
                  </button>
                );
              })}
            </div>

            {styleId === "custom" && (
              <div className="mt-2.5 flex items-center gap-2">
                <label
                  htmlFor="ascii-custom-chars"
                  className="text-[11px] text-[#8e8e98] shrink-0"
                >
                  Your characters
                </label>
                <input
                  id="ascii-custom-chars"
                  type="text"
                  value={customChars}
                  onChange={(e) => setCustomChars(e.target.value.slice(0, 16))}
                  placeholder="@#%&*"
                  className="h-9 w-36 px-2.5 font-mono text-[13px] text-[#ececef] bg-[#0b0b0c] border border-[#2c2c33] rounded-[2px] focus:outline-none focus:border-[#d48f38]"
                />
                <span className="text-[11px] text-[#6c6c77]">dark → light, top → bottom</span>
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
              <label className="flex items-center gap-2 text-[12px] text-[#c6c6ce] cursor-pointer min-h-[28px]">
                <input
                  type="checkbox"
                  checked={border}
                  onChange={(e) => setBorder(e.target.checked)}
                  className="w-4 h-4 accent-[#d48f38] rounded-[1px]"
                />
                Border frame
              </label>

              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[#8e8e98] mr-0.5">Color</span>
                {TEXT_COLORS.map((c) => {
                  const active = colorHex.toLowerCase() === c.hex.toLowerCase();
                  return (
                    <button
                      key={c.id}
                      type="button"
                      title={c.label}
                      aria-label={`Text color ${c.label}`}
                      onClick={() => setColorHex(c.hex)}
                      className={`h-6 w-6 rounded-full border-2 transition-colors ${
                        active ? "border-[#ececef]" : "border-[#2c2c33] hover:border-[#4a4a54]"
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Live preview */}
          <div>
            <span className="block text-[11px] font-medium tracking-[0.05em] uppercase text-[#8e8e98] mb-2">
              Preview
            </span>
            <div className="bg-[#0b0b0c] border border-[#232328] rounded-[2px] px-3 py-4 overflow-x-auto">
              {hasText ? (
                <pre
                  aria-label="ASCII art preview"
                  className="font-mono leading-[1.15] whitespace-pre text-center mx-auto w-max"
                  style={{ color: colorHex, fontSize: `${fontSize}px` }}
                >
                  {art}
                </pre>
              ) : (
                <p className="text-center text-[12px] text-[#6c6c77] py-6">
                  Type a name or message above to see your ASCII art here.
                </p>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="space-y-2 pb-1">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => void handleCopyAscii()}
                disabled={!hasText}
                className="h-10 flex items-center justify-center gap-1.5 text-[12px] font-medium bg-[#d48f38] hover:bg-[#e4a14d] disabled:bg-[#26262c] disabled:text-[#6c6c77] text-[#111113] rounded-[2px] transition-colors"
              >
                {copiedKind === "ascii" ? (
                  <Check className="w-4 h-4" strokeWidth={2} />
                ) : (
                  <Copy className="w-4 h-4" strokeWidth={2} />
                )}
                {copiedKind === "ascii" ? "Copied" : "Copy ASCII"}
              </button>
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                disabled={!hasText}
                className="h-10 flex items-center justify-center gap-1.5 text-[12px] font-semibold bg-[#19191d] hover:bg-[#232329] disabled:opacity-40 border border-[#d48f38]/60 text-[#ececef] rounded-[2px] transition-colors"
              >
                {copiedKind === "link" ? (
                  <Check className="w-4 h-4" strokeWidth={2} />
                ) : (
                  <Link2 className="w-4 h-4" strokeWidth={2} />
                )}
                {copiedKind === "link" ? "Link copied" : "Copy share link"}
              </button>
              <button
                type="button"
                onClick={handleDownloadTxt}
                disabled={!hasText}
                className="h-10 flex items-center justify-center gap-1.5 text-[12px] bg-[#19191d] hover:bg-[#232329] disabled:opacity-40 border border-[#2c2c33] text-[#ececef] rounded-[2px] transition-colors"
              >
                <FileText className="w-4 h-4" strokeWidth={1.75} />
                .TXT
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadPng()}
                disabled={!hasText}
                className="h-10 flex items-center justify-center gap-1.5 text-[12px] bg-[#19191d] hover:bg-[#232329] disabled:opacity-40 border border-[#2c2c33] text-[#ececef] rounded-[2px] transition-colors"
              >
                <ImageIcon className="w-4 h-4" strokeWidth={1.75} />
                PNG
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              disabled={!hasText}
              className="w-full h-9 flex items-center justify-center gap-1.5 text-[12px] text-[#c6c6ce] hover:text-[#ececef] bg-[#19191d] hover:bg-[#232329] disabled:opacity-40 border border-[#2c2c33] rounded-[2px] transition-colors"
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
              Share… (WhatsApp / Telegram / Instagram)
            </button>
            <p className="text-[11px] leading-relaxed text-[#6c6c77]">
              The share link carries your message + character style in the URL itself — it works
              on any device, no upload. PNG downloads include the{" "}
              <span className="text-[#9c9ca6]">@Whosekirito</span> watermark.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
