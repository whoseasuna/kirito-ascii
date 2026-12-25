/**
 * Text / name -> big ASCII art rendering for KiritoASCII (by @Whosekirito).
 *
 * A tiny built-in 5-row block font turns any message ("HAPPY BIRTHDAY",
 * "I ♥ YOU", a custom name, …) into ASCII-art text. The fill characters are
 * selectable styles ("select ASCII character"), optionally a custom character
 * set typed by the user. Pure string logic — unit-testable without a DOM.
 */

export type AsciiCharStyleId = "block" | "classic" | "dots" | "stars" | "hearts" | "custom";

export interface AsciiCharStyle {
  id: AsciiCharStyleId;
  label: string;
  /** Gradient characters, ordered darkest -> lightest (top row uses darkest). */
  chars: string;
  sample: string;
}

export const ASCII_CHAR_STYLES: AsciiCharStyle[] = [
  { id: "block", label: "Block", chars: "█▓▒░", sample: "█▓▒░" },
  { id: "classic", label: "Classic", chars: "#@%*+=", sample: "#@%*+=" },
  { id: "dots", label: "Dots", chars: "●•·", sample: "●•·" },
  { id: "stars", label: "Stars", chars: "★✶*", sample: "★✶*" },
  { id: "hearts", label: "Hearts", chars: "♥♡", sample: "♥♡" },
  { id: "custom", label: "Custom", chars: "#", sample: "#@%&" },
];

export interface AsciiTextPreset {
  id: string;
  label: string;
  text: string;
}

export const ASCII_TEXT_PRESETS: AsciiTextPreset[] = [
  { id: "birthday", label: "Happy Birthday", text: "HAPPY\nBIRTHDAY" },
  { id: "love", label: "I Love You", text: "I ♥ YOU" },
  { id: "congrats", label: "Congratulations", text: "CONGRATS!" },
  { id: "thanks", label: "Thank You", text: "THANK YOU" },
  { id: "welcome", label: "Welcome", text: "WELCOME" },
  { id: "newyear", label: "Happy New Year", text: "HAPPY\nNEW YEAR" },
  { id: "missyou", label: "Miss You", text: "MISS YOU" },
  { id: "proud", label: "Proud of You", text: "PROUD OF YOU" },
];

export interface AsciiTextOptions {
  styleId: AsciiCharStyleId;
  customChars?: string;
  border?: boolean;
}

export interface AsciiTextSharePayload {
  t: string; // the message / name text (may contain \n)
  s: AsciiCharStyleId; // character style id
  c?: string; // custom characters (style "custom")
  b?: 1; // border on
  col?: string; // preview/PNG color hex
}

// 5-row block font. '#' = filled pixel, '.' = empty. Keys are uppercase.
const FONT: Record<string, string[]> = {
  A: [".###.", "#...#", "#####", "#...#", "#...#"],
  B: ["####.", "#...#", "####.", "#...#", "####."],
  C: [".####", "#....", "#....", "#....", ".####"],
  D: ["####.", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "####.", "#....", "#####"],
  F: ["#####", "#....", "####.", "#....", "#...."],
  G: [".####", "#....", "#.###", "#...#", ".###."],
  H: ["#...#", "#...#", "#####", "#...#", "#...#"],
  I: [".###.", "..#..", "..#..", "..#..", ".###."],
  J: ["..###", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "###..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#"],
  N: ["#...#", "##..#", "#.#.#", "#..##", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "####.", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#.#.#", ".##.#"],
  R: ["####.", "#...#", "####.", "#.#..", "#..#."],
  S: [".####", "#....", ".###.", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#.#.#", "##.##", "#...#"],
  X: ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"],
  Y: ["#...#", ".#.#.", "..#..", "..#..", "..#.."],
  Z: ["#####", "...#.", "..#..", ".#...", "#####"],
  "0": [".###.", "#..##", "#.#.#", "##..#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "..###", ".#...", "#####"],
  "3": [".###.", "#...#", "..###", "#...#", ".###."],
  "4": ["#...#", "#...#", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "####."],
  "6": [".###.", "#....", "####.", "#...#", ".###."],
  "7": ["#####", "...#.", "..#..", "..#..", "..#.."],
  "8": [".###.", "#...#", ".###.", "#...#", ".###."],
  "9": [".###.", "#...#", ".####", "....#", ".###."],
  " ": ["...", "...", "...", "...", "..."],
  "!": ["..#..", "..#..", "..#..", ".....", "..#.."],
  "?": [".###.", "#...#", "..###", ".....", "..#.."],
  ".": [".....", ".....", ".....", ".....", ".#..."],
  ",": [".....", ".....", ".....", ".#.#.", ".#..."],
  "'": ["..#..", "..#..", ".....", ".....", "....."],
  "-": [".....", ".....", "#####", ".....", "....."],
  "+": [".....", "..#..", "#####", "..#..", "....."],
  "&": [".#.#.", "#...#", ".#.#.", "#.#.#", ".##.#"],
  "♥": ["#...#", "#####", "#####", ".###.", "..#.."],
  "★": ["..#..", "#####", ".###.", "##.##", "#...#"],
};

const ROWS = 5;
const LETTER_GAP = " ";

function glyphFor(ch: string): string[] {
  const upper = ch.toUpperCase();
  return FONT[upper] ?? FONT["?"]!;
}

function styleChars(options: AsciiTextOptions): string {
  if (options.styleId === "custom") {
    const cleaned = (options.customChars ?? "")
      .split("")
      .filter((c) => c !== " " && c !== "\n")
      .join("");
    return cleaned.length > 0 ? cleaned : "#";
  }
  const found = ASCII_CHAR_STYLES.find((s) => s.id === options.styleId);
  return found ? found.chars : "#";
}

/** Render one line of text into 5 rows of ASCII characters. */
function renderLine(line: string, chars: string[]): string[] {
  const rows: string[] = Array.from({ length: ROWS }, () => "");
  for (const ch of line) {
    const glyph = glyphFor(ch);
    for (let r = 0; r < ROWS; r++) {
      const rowStr = glyph[r] ?? "";
      let rendered = "";
      // Vertical gradient: top row darkest (chars[0]), bottom row lightest.
      const fillIdx = Math.min(chars.length - 1, Math.floor((r / ROWS) * chars.length));
      const fill = chars[fillIdx] ?? chars[0] ?? "#";
      for (const px of rowStr) rendered += px === "#" ? fill : " ";
      rows[r] += rendered + LETTER_GAP;
    }
  }
  return rows.map((row) => row.replace(/\s+$/, ""));
}

/** Render a full message (multi-line supported) to ASCII art text. */
export function renderAsciiText(text: string, options: AsciiTextOptions): string {
  const chars = styleChars(options).split("");
  const safeText = (text || "").replace(/\t/g, " ").slice(0, 400);
  const lines = safeText.split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (line.trim().length === 0) {
      out.push("");
      continue;
    }
    out.push(...renderLine(line, chars));
  }

  if (options.border) {
    const width = Math.max(1, ...out.map((l) => l.length));
    const edge = (chars[0] ?? "#").repeat(width + 4);
    const framed = [edge];
    for (const l of out) {
      framed.push(`${chars[0] ?? "#"} ${l.padEnd(width)} ${chars[0] ?? "#"}`);
    }
    framed.push(edge);
    return framed.join("\n");
  }
  return out.join("\n");
}

/** Suggested monospace font size (px) so the widest line fits ~640px. */
export function suggestedFontSize(art: string): number {
  const width = Math.max(1, ...art.split("\n").map((l) => l.length));
  return Math.max(6, Math.min(20, Math.floor(640 / Math.max(8, width))));
}

/** File name slug from the first line of a message. */
export function asciiTextFileSlug(text: string): string {
  const first = (text.split("\n")[0] ?? "kirito-ascii-text")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return first.length > 0 ? first : "kirito-ascii-text";
}

// --- Share-link payload (?t=<base64url>) ---------------------------------

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodeTextSharePayload(payload: AsciiTextSharePayload): string {
  return toBase64Url(JSON.stringify(payload));
}

export function decodeTextSharePayload(encoded: string): AsciiTextSharePayload | null {
  try {
    const parsed = JSON.parse(fromBase64Url(encoded)) as Partial<AsciiTextSharePayload>;
    if (!parsed || typeof parsed.t !== "string") return null;
    const styleIds: string[] = ASCII_CHAR_STYLES.map((s) => s.id);
    return {
      t: parsed.t.slice(0, 400),
      s: styleIds.includes(parsed.s ?? "") ? (parsed.s as AsciiCharStyleId) : "block",
      c: typeof parsed.c === "string" ? parsed.c.slice(0, 32) : undefined,
      b: parsed.b === 1 ? 1 : undefined,
      col:
        typeof parsed.col === "string" && /^#[0-9a-fA-F]{6}$/.test(parsed.col)
          ? parsed.col
          : undefined,
    };
  } catch {
    return null;
  }
}

/** Read a text-ASCII share payload from ?t= in the current URL, if present. */
export function getTextShareFromLocation(): AsciiTextSharePayload | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("t");
  if (!raw) return null;
  return decodeTextSharePayload(raw);
}
