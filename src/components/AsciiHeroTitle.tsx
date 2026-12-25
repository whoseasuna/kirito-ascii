"use client";

import React, { useEffect, useMemo, useState } from "react";

const HERO_LINES = ["Convert your photo or video", "into ASCII art"];
const SCRAMBLE_GLYPHS = ".:-=+*#%@";

function hash(index: number, seed: number): number {
  let h = (index * 374761393 + seed * 668265263) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  h = h ^ (h >> 16);
  return (h >>> 0) / 4294967296;
}

interface GlyphSpec {
  char: string;
  key: string;
  lineIdx: number;
  offsetX: number;
  offsetY: number;
  delay: number;
  altChar: string;
}

export default function AsciiHeroTitle() {
  const [settled, setSettled] = useState(false);
  const [progress, setProgress] = useState(0);

  const lines = useMemo<GlyphSpec[][]>(() => {
    let globalIdx = 0;
    return HERO_LINES.map((line, lineIdx) =>
      Array.from(line).map((char, charIdx) => {
        const idx = globalIdx++;
        const offsetX = (hash(idx, 11) - 0.5) * 90;
        const offsetY = (hash(idx, 23) - 0.5) * 64;
        const delay = hash(idx, 37) * 0.34;
        const altChar =
          char === " "
            ? " "
            : SCRAMBLE_GLYPHS[Math.floor(hash(idx, 53) * SCRAMBLE_GLYPHS.length)] ?? "#";
        return {
          char,
          key: `${lineIdx}-${charIdx}`,
          lineIdx,
          offsetX,
          offsetY,
          delay,
          altChar,
        };
      })
    );
  }, []);

  useEffect(() => {
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      queueMicrotask(() => {
        setProgress(1);
        setSettled(true);
      });
      return;
    }

    const durationMs = 2000;
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      setProgress(t);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setSettled(true);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <h1
      aria-label="Convert your photo or video into ASCII art"
      className="font-[family-name:var(--font-doto)] text-[22px] sm:text-[32px] lg:text-[38px] font-semibold tracking-[0.04em] uppercase leading-[1.2] mb-6 select-none"
    >
      {lines.map((line, lIdx) =>
        settled ? (
          <span key={lIdx} className="block hero-cmf-shimmer">
            {HERO_LINES[lIdx]}
          </span>
        ) : (
          <span key={lIdx} className="block text-[#ececef]">
            {line.map((g) => {
              if (g.char === " ") {
                return (
                  <span key={g.key} className="inline-block w-[0.38em]">
                    {"\u00A0"}
                  </span>
                );
              }
              const localRaw = Math.max(0, Math.min(1, (progress - g.delay) / (1 - g.delay)));
              const eased = 1 - Math.pow(1 - localRaw, 3);
              const tx = g.offsetX * (1 - eased);
              const ty = g.offsetY * (1 - eased);
              const opacity = 0.08 + 0.92 * Math.min(1, localRaw * 1.3);
              const displayChar = localRaw < 0.42 ? g.altChar : g.char;

              return (
                <span
                  key={g.key}
                  className="inline-block will-change-transform"
                  style={{
                    transform: `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`,
                    opacity,
                    color: localRaw > 0.3 && localRaw < 0.65 ? "#e4a14d" : undefined,
                  }}
                >
                  {displayChar}
                </span>
              );
            })}
          </span>
        )
      )}
    </h1>
  );
}
