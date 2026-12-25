"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Link2, Loader2, Share2, X } from "lucide-react";
import type { AnimationSettings } from "@/engine/asciiAnimations";
import { formatBytes } from "@/engine/mediaLoader";
import {
  createSharedLink,
  SHARE_CREATOR,
  SHARE_MAX_FILE_BYTES,
  shareCreationText,
} from "@/engine/share";
import type { AsciiSettings, LoadedMedia } from "@/engine/types";

interface ShareDialogProps {
  open: boolean;
  media: LoadedMedia | null;
  settings: AsciiSettings;
  animation: AnimationSettings;
  onClose: () => void;
}

type Phase = "ready" | "uploading" | "done" | "error";

export default function ShareDialog({
  open,
  media,
  settings,
  animation,
  onClose,
}: ShareDialogProps) {
  const [phase, setPhase] = useState<Phase>("ready");
  const [link, setLink] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const startedRef = useRef(false);

  const tooLarge = Boolean(media && media.sizeBytes > SHARE_MAX_FILE_BYTES);

  const startUpload = useCallback(async () => {
    if (!media || tooLarge) return;
    setPhase("uploading");
    setErrorMsg("");
    setCopied(false);
    try {
      const result = await createSharedLink(media.file, {
        kind: media.kind,
        settings,
        animation,
      });
      setLink(result.fullUrl);
      setPhase("done");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not create the share link. Please try again."
      );
      setPhase("error");
    }
  }, [media, settings, animation, tooLarge]);

  // Auto-create the link as soon as the dialog opens for a loaded creation.
  useEffect(() => {
    if (!open || !media) return;
    if (startedRef.current) return;
    startedRef.current = true;
    void startUpload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, media?.name]);

  useEffect(() => {
    if (!open) startedRef.current = false;
  }, [open]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleNativeShare = async () => {
    const text = shareCreationText(link, media?.name);
    try {
      if (navigator.share) {
        await navigator.share({ title: `KiritoASCII by ${SHARE_CREATOR}`, text, url: link });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      // User dismissed the share sheet — nothing to do.
    }
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(shareCreationText(link, media?.name))}`;
  const telegramHref = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(
    shareCreationText(link, media?.name)
  )}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share ASCII creation with a link"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#060607]/80 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && phase !== "uploading") onClose();
      }}
    >
      <div className="w-full max-w-[480px] max-h-[92dvh] overflow-y-auto bg-[#121214] border border-[#2c2c33] sm:rounded-[4px] shadow-2xl">
        <div className="px-5 py-4 border-b border-[#232328] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link2 className="w-4 h-4 text-[#d48f38] shrink-0" strokeWidth={2} />
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold text-[#ececef] leading-tight">
                Share with a link
              </h2>
              <p className="text-[11px] text-[#7a7a85] truncate">
                No video export or download — anyone can open it
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={phase === "uploading"}
            className="h-8 w-8 flex items-center justify-center text-[#9c9ca6] hover:text-[#ececef] hover:bg-[#1d1d22] rounded-[2px] disabled:opacity-40 shrink-0"
            aria-label="Close share dialog"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4">
          {media && (
            <div className="flex items-center justify-between gap-3 text-[12px] bg-[#19191d] border border-[#26262c] rounded-[2px] px-3 py-2.5">
              <span className="truncate text-[#d6d6dc]" title={media.name}>
                {media.name}
              </span>
              <span className="shrink-0 font-mono text-[11px] text-[#8e8e98]">
                {media.kind} · {formatBytes(media.sizeBytes)}
              </span>
            </div>
          )}

          {tooLarge && (
            <div className="flex gap-2 text-[12px] leading-relaxed text-[#e4cf9c] bg-[#1e1a12] border border-[#4d3f22] rounded-[2px] px-3 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-px" strokeWidth={1.75} />
              <span>
                This file is over the 24 MB share-link limit. Use a shorter clip for a share
                link, or use Export below for the full file.
              </span>
            </div>
          )}

          {phase === "uploading" && (
            <div className="flex items-center gap-2.5 text-[13px] text-[#c6c6ce] py-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#d48f38]" strokeWidth={2} />
              Creating your link…
            </div>
          )}

          {phase === "error" && (
            <>
              <div className="flex gap-2 text-[12px] leading-relaxed text-[#e6b3b3] bg-[#1d1313] border border-[#4d2828] rounded-[2px] px-3 py-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-px" strokeWidth={1.75} />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => void startUpload()}
                className="w-full h-10 text-[13px] font-medium bg-[#19191d] hover:bg-[#232329] border border-[#2c2c33] text-[#ececef] rounded-[2px]"
              >
                Try again
              </button>
            </>
          )}

          {phase === "done" && link && (
            <>
              <div>
                <label
                  htmlFor="share-link-input"
                  className="block text-[11px] font-medium tracking-[0.05em] uppercase text-[#8e8e98] mb-1.5"
                >
                  Your special link — share it anywhere
                </label>
                <div className="flex gap-2">
                  <input
                    id="share-link-input"
                    type="text"
                    readOnly
                    value={link}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 h-10 px-3 font-mono text-[12px] text-[#ececef] bg-[#0b0b0c] border border-[#d48f38]/60 rounded-[2px] focus:outline-none focus:border-[#d48f38]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="h-10 px-3.5 flex items-center gap-1.5 text-[12px] font-medium bg-[#d48f38] hover:bg-[#e4a14d] text-[#111113] rounded-[2px] shrink-0"
                  >
                    {copied ? (
                      <Check className="w-4 h-4" strokeWidth={2} />
                    ) : (
                      <Link2 className="w-4 h-4" strokeWidth={2} />
                    )}
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="h-9 flex items-center justify-center gap-1.5 text-[12px] text-[#ececef] bg-[#19191d] hover:bg-[#232329] border border-[#2c2c33] rounded-[2px]"
                >
                  <Share2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Share…
                </button>
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 flex items-center justify-center text-[12px] text-[#ececef] bg-[#19191d] hover:bg-[#232329] border border-[#2c2c33] rounded-[2px]"
                >
                  WhatsApp
                </a>
                <a
                  href={telegramHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 flex items-center justify-center text-[12px] text-[#ececef] bg-[#19191d] hover:bg-[#232329] border border-[#2c2c33] rounded-[2px]"
                >
                  Telegram
                </a>
              </div>

              <p className="text-[11px] leading-relaxed text-[#8e8e98]">
                Anyone with this link can open your ASCII creation in KiritoASCII — with this
                exact style and the <span className="text-[#c6c6ce]">@Whosekirito</span>{" "}
                watermark. The link works for 30 days. People who open it can remix it, but
                your link always shows your version.
              </p>
            </>
          )}

          {(!media || phase === "ready") && !tooLarge && (
            <p className="text-[12px] leading-relaxed text-[#8e8e98]">
              Load an image or video first, style it, then tap Share link. Your file and style
              are uploaded to Cloudflare only to create this link.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
