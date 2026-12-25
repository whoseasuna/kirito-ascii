import { FONT_FAMILY_OPTIONS, type TextOverlayClip } from "./timelineTypes";

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(0,0,0,${alpha})`;
  const n = Number.parseInt(clean, 16);
  if (Number.isNaN(n)) return `rgba(0,0,0,${alpha})`;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
}

/**
 * Renders active text overlays at any target canvas resolution (preview or video export).
 * Font sizes scale proportionally relative to a 720p reference height so preview & export match 1:1.
 */
export function renderTextOverlaysOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  clips: TextOverlayClip[],
  currentTime: number,
  selectedTextId?: string | null
): void {
  const active = clips.filter(
    (c) => currentTime >= c.startTime && currentTime < c.startTime + c.duration && c.text.trim().length > 0
  );
  if (active.length === 0) return;

  const scale = height / 720;

  ctx.save();
  for (const clip of active) {
    const fontMeta = FONT_FAMILY_OPTIONS.find((f) => f.id === clip.fontFamily);
    const fontFamilyCss = fontMeta ? fontMeta.css : FONT_FAMILY_OPTIONS[0]!.css;
    const fontSize = Math.max(10, clip.fontSize * scale);
    const fontStyle = clip.italic ? "italic" : "normal";
    const fontWeight = clip.bold ? "700" : "500";
    ctx.font = `${fontStyle} ${fontWeight} ${fontSize.toFixed(1)}px ${fontFamilyCss}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = clip.align;

    const lines = clip.text.split("\n");
    const lineHeight = fontSize * 1.24;
    const padX = fontSize * 0.48;
    const padY = fontSize * 0.28;

    let maxLineW = 0;
    for (const line of lines) {
      const m = ctx.measureText(line);
      if (m.width > maxLineW) maxLineW = m.width;
    }

    const totalH = lines.length * lineHeight;
    const anchorX = (clip.x / 100) * width;
    const anchorY = (clip.y / 100) * height;

    let boxLeft = anchorX - maxLineW / 2 - padX;
    if (clip.align === "left") boxLeft = anchorX - padX;
    if (clip.align === "right") boxLeft = anchorX - maxLineW - padX;

    const boxTop = anchorY - totalH / 2 - padY;
    const boxW = maxLineW + padX * 2;
    const boxH = totalH + padY * 2;

    // Background block for box / terminal / editorial or custom opacity > 0
    if (clip.backgroundOpacity > 0.01) {
      ctx.fillStyle = hexToRgba(clip.backgroundColor, clip.backgroundOpacity);
      ctx.fillRect(boxLeft, boxTop, boxW, boxH);
    }

    // Subtle crisp border for terminal / editorial styles
    if (clip.stylePreset === "terminal") {
      ctx.strokeStyle = hexToRgba(clip.color, 0.7);
      ctx.lineWidth = Math.max(1, scale * 1.5);
      ctx.strokeRect(boxLeft, boxTop, boxW, boxH);
    } else if (clip.stylePreset === "editorial") {
      ctx.strokeStyle = hexToRgba(clip.color, 0.28);
      ctx.lineWidth = Math.max(1, scale * 1.2);
      ctx.strokeRect(boxLeft, boxTop, boxW, boxH);
    }

    // Draw text lines
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const ly = anchorY - totalH / 2 + (i + 0.5) * lineHeight;

      if (clip.stylePreset === "outline") {
        ctx.strokeStyle = "rgba(0,0,0,0.92)";
        ctx.lineWidth = Math.max(2, fontSize * 0.12);
        ctx.lineJoin = "round";
        ctx.strokeText(line, anchorX, ly);
      }

      ctx.fillStyle = clip.color;
      ctx.fillText(line, anchorX, ly);
    }

    // Subtle selection reticle in Edit preview mode (never drawn during export since selectedTextId is null)
    if (selectedTextId && selectedTextId === clip.id) {
      ctx.save();
      ctx.strokeStyle = "#d48f38";
      ctx.lineWidth = Math.max(1, scale * 1.5);
      ctx.setLineDash([Math.max(4, 5 * scale), Math.max(3, 4 * scale)]);
      ctx.strokeRect(boxLeft - 3, boxTop - 3, boxW + 6, boxH + 6);
      ctx.restore();
    }
  }
  ctx.restore();
}

export const WATERMARK_HANDLE = "@Whosekirito";

// Exact Instagram icon paths provided for the bottom-right video watermark
const IG_PATH_OUTLINE =
  "M9 22H15C20 22 22 20 22 15V9C22 4 20 2 15 2H9C4 2 2 4 2 9V15C2 20 4 22 9 22Z";
const IG_PATH_LENS =
  "M12 15.5C13.933 15.5 15.5 13.933 15.5 12C15.5 10.067 13.933 8.5 12 8.5C10.067 8.5 8.5 10.067 8.5 12C8.5 13.933 10.067 15.5 12 15.5Z";
const IG_PATH_DOT = "M17.6361 7H17.6477";

/**
 * Draws the subtle Instagram icon + @Whosekirito watermark in the very bottom-right corner
 * of a target canvas (used for exported videos and PNG frames).
 */
export function renderWatermarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  const scale = Math.max(0.55, Math.min(2.0, Math.min(width, height) / 720));
  const fontSize = Math.round(11 * scale);
  const iconSize = Math.round(11 * scale);
  const gap = Math.round(4 * scale);
  const padX = Math.round(6 * scale);
  const padY = Math.round(3 * scale);
  const margin = Math.round(6 * scale);

  ctx.save();
  ctx.font = `500 ${fontSize}px "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  const textW = ctx.measureText(WATERMARK_HANDLE).width;
  const totalW = padX + iconSize + gap + textW + padX;
  const totalH = Math.max(iconSize, fontSize) + padY * 2;
  const boxX = width - margin - totalW;
  const boxY = height - margin - totalH;

  // Light subtle scrim so the small low-opacity watermark stays readable without distracting
  ctx.fillStyle = "rgba(11, 11, 12, 0.30)";
  ctx.fillRect(boxX, boxY, totalW, totalH);

  // Draw Instagram SVG icon via Path2D
  const iconX = boxX + padX;
  const iconY = boxY + (totalH - iconSize) / 2;
  ctx.save();
  ctx.translate(iconX, iconY);
  const iconScale = iconSize / 24;
  ctx.scale(iconScale, iconScale);
  ctx.strokeStyle = "rgba(236, 236, 239, 0.52)";
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (typeof Path2D !== "undefined") {
    ctx.stroke(new Path2D(IG_PATH_OUTLINE));
    ctx.stroke(new Path2D(IG_PATH_LENS));
    ctx.stroke(new Path2D(IG_PATH_DOT));
  }
  ctx.restore();

  // Draw @Whosekirito handle
  ctx.fillStyle = "rgba(236, 236, 239, 0.52)";
  ctx.fillText(WATERMARK_HANDLE, iconX + iconSize + gap, boxY + totalH / 2 + 0.5);
  ctx.restore();
}
