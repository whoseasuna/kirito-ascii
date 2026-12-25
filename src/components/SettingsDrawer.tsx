"use client";

import React from "react";
import { RotateCcw, ShieldCheck, X } from "lucide-react";
import type {
  ActiveRendererBackend,
  BrowserCapabilities,
  QualityMode,
  RendererBackend,
} from "@/engine/types";

interface SettingsDrawerProps {
  open: boolean;
  qualityMode: QualityMode;
  rendererBackend: RendererBackend;
  activeBackend: ActiveRendererBackend;
  showPerfOverlay: boolean;
  capabilities: BrowserCapabilities;
  onQualityModeChange: (mode: QualityMode) => void;
  onRendererBackendChange: (backend: RendererBackend) => void;
  onShowPerfOverlayChange: (show: boolean) => void;
  onResetPreferences: () => void;
  onClose: () => void;
}

export default function SettingsDrawer({
  open,
  qualityMode,
  rendererBackend,
  activeBackend,
  showPerfOverlay,
  capabilities,
  onQualityModeChange,
  onRendererBackendChange,
  onShowPerfOverlayChange,
  onResetPreferences,
  onClose,
}: SettingsDrawerProps) {
  if (!open) return null;

  const capRows = [
    { label: "Web Workers", ok: capabilities.webWorker },
    { label: "WebGL2 Acceleration", ok: capabilities.webgl2 },
    { label: "OffscreenCanvas", ok: capabilities.offscreenCanvas },
    { label: "requestVideoFrameCallback", ok: capabilities.requestVideoFrameCallback },
    { label: "MediaRecorder Export", ok: capabilities.mediaRecorder },
    { label: "canvas.captureStream()", ok: capabilities.canvasCaptureStream },
    { label: "Web Audio Capture", ok: capabilities.webAudio },
    { label: "WebCodecs VideoEncoder", ok: capabilities.webCodecsVideoEncoder },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Studio settings"
      className="fixed inset-0 z-50 flex justify-end bg-[#060607]/75"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-[360px] h-full bg-[#131316] border-l border-[#26262c] flex flex-col"
        style={{ paddingTop: "var(--safe-top)", paddingBottom: "var(--safe-bottom)" }}
      >
        <div className="h-12 px-4 border-b border-[#232328] flex items-center justify-between shrink-0">
          <h2 className="text-[12px] font-medium tracking-[0.06em] uppercase text-[#ececef]">
            Engine & Privacy
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 flex items-center justify-center text-[#8e8e98] hover:text-[#ececef] rounded-[2px]"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {/* Quality mode */}
          <div>
            <span className="block text-[11px] font-medium tracking-[0.05em] uppercase text-[#8e8e98] mb-2">
              Rendering quality
            </span>
            <div className="space-y-1.5">
              {(
                [
                  {
                    id: "performance",
                    title: "Performance",
                    desc: "Capped at 160 cols, favors battery & older phones",
                  },
                  {
                    id: "balanced",
                    title: "Balanced",
                    desc: "Up to 220 cols with adaptive video frame scaling",
                  },
                  {
                    id: "high",
                    title: "High Quality",
                    desc: "Up to 360 cols, maximum detail for stills & desktops",
                  },
                ] as Array<{ id: QualityMode; title: string; desc: string }>
              ).map((item) => {
                const active = qualityMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onQualityModeChange(item.id)}
                    className={`w-full px-3 py-2.5 text-left rounded-[2px] border transition-colors ${
                      active
                        ? "border-[#d48f38] bg-[#d48f38]/12"
                        : "border-[#26262c] hover:border-[#383840]"
                    }`}
                  >
                    <div className="text-[12px] text-[#ececef] font-medium">{item.title}</div>
                    <div className="text-[11px] text-[#7a7a85] mt-0.5">{item.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Renderer backend */}
          <div className="pt-4 border-t border-[#232328]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-medium tracking-[0.05em] uppercase text-[#8e8e98]">
                Renderer backend
              </span>
              <span className="font-mono text-[10px] text-[#d48f38]">
                Active: {activeBackend === "webgl2" ? "WebGL2" : "Canvas 2D"}
              </span>
            </div>
            <div className="grid grid-cols-3 border border-[#2c2c33] rounded-[2px] overflow-hidden">
              {(
                [
                  { id: "auto", label: "Auto" },
                  { id: "canvas2d", label: "Canvas 2D" },
                  { id: "webgl2", label: "WebGL2" },
                ] as Array<{ id: RendererBackend; label: string }>
              ).map((b, idx) => {
                const disabled = b.id === "webgl2" && !capabilities.webgl2;
                const active = rendererBackend === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => onRendererBackendChange(b.id)}
                    className={`h-9 text-[11px] transition-colors disabled:opacity-35 ${
                      idx > 0 ? "border-l border-[#2c2c33]" : ""
                    } ${
                      active
                        ? "bg-[#d48f38]/16 text-[#ececef] font-medium"
                        : "text-[#8e8e98] hover:text-[#ececef]"
                    }`}
                  >
                    {b.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Telemetry */}
          <div className="pt-4 border-t border-[#232328]">
            <label className="flex items-center justify-between text-[12px] text-[#c6c6ce] cursor-pointer min-h-[36px]">
              <span>Show render telemetry bar</span>
              <input
                type="checkbox"
                checked={showPerfOverlay}
                onChange={(e) => onShowPerfOverlayChange(e.target.checked)}
                className="w-4 h-4 accent-[#d48f38] rounded-[1px]"
              />
            </label>
          </div>

          {/* Local privacy guarantee */}
          <div className="pt-4 border-t border-[#232328] space-y-2">
            <div className="flex items-center gap-2 text-[11px] font-medium tracking-[0.05em] uppercase text-[#a5d4b2]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#5ea372]" strokeWidth={1.75} />
              On-device processing
            </div>
            <p className="text-[11px] leading-relaxed text-[#8e8e98]">
              Editing and rendering happen locally in this tab. Nothing is uploaded unless you
              tap <span className="text-[#ececef]">Share link</span> — then only that one file and
              its style settings are sent to Cloudflare to create your public link (kept 30 days).
              Anyone with the link can view it. Preferences stay in localStorage.
            </p>
          </div>

          {/* Capability matrix */}
          <div className="pt-4 border-t border-[#232328]">
            <span className="block text-[11px] font-medium tracking-[0.05em] uppercase text-[#8e8e98] mb-2">
              Browser capabilities
            </span>
            <div className="divide-y divide-[#1f1f24] border-y border-[#1f1f24]">
              {capRows.map((row) => (
                <div
                  key={row.label}
                  className="py-1.5 flex items-center justify-between text-[11px]"
                >
                  <span className="text-[#9c9ca6] font-mono">{row.label}</span>
                  <span
                    className={`font-mono text-[10px] ${
                      row.ok ? "text-[#5ea372]" : "text-[#6c6c77]"
                    }`}
                  >
                    {row.ok ? "Supported" : "Unavailable"}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Reset */}
          <div className="pt-2">
            <button
              type="button"
              onClick={onResetPreferences}
              className="w-full h-9 flex items-center justify-center gap-2 text-[11px] text-[#9c9ca6] hover:text-[#ececef] border border-[#2c2c33] hover:border-[#3f3f47] rounded-[2px] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
              Reset saved preferences
            </button>
          </div>
        </div>

        {/* Creator credit */}
        <div className="px-4 py-3 border-t border-[#232328] flex items-center justify-center shrink-0">
          <span
            className="inline-flex items-center gap-1.5 text-[11px] text-[#8e8e98] hover:text-[#ececef] transition-colors group"
          >
            <span>Created by</span>
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="text-[#a0a0aa] group-hover:text-[#d48f38] transition-colors shrink-0"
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
            <span className="font-mono text-[#c6c6ce] group-hover:text-[#ececef]">
              @Whosekirito
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
