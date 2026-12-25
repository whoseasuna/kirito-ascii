import type { AnimationSettings } from "./asciiAnimations";
import type { AsciiSettings, MediaKind } from "./types";

/**
 * Share-link support for KiritoASCII (by @Whosekirito).
 *
 * "Share link" uploads the current source file + its ASCII style settings to
 * the Cloudflare Worker (see worker.js) and returns a short public URL like
 * /s/aB3xK9... Anyone who opens that URL gets the exact same media and style
 * loaded into the studio — no video export / download step needed.
 * Links expire after 30 days (KV TTL in the Worker).
 */

export const SHARE_MAX_FILE_BYTES = 24 * 1024 * 1024; // 24 MB (KV value limit)
export const SHARE_CREATOR = "@Whosekirito";
export const SHARE_SITE_NAME = "KiritoASCII";

export interface SharedCreationMeta {
  id: string;
  name: string;
  mimeType: string;
  kind: MediaKind;
  sizeBytes: number;
  settings?: Partial<AsciiSettings>;
  animation?: Partial<AnimationSettings>;
  createdAt: string;
  creator: string;
}

export interface SharedCreation {
  meta: SharedCreationMeta;
  file: File;
}

function friendlyError(body: unknown, status: number): string {
  if (body && typeof body === "object" && "error" in body) {
    const msg = (body as { error?: unknown }).error;
    if (typeof msg === "string" && msg.length > 0) return msg;
  }
  return `Request failed (${status}). Please try again.`;
}

/** Upload media + style and return the public share URL. */
export async function createSharedLink(
  file: File,
  payload: {
    kind: MediaKind;
    settings: AsciiSettings;
    animation: AnimationSettings;
  }
): Promise<{ id: string; url: string; fullUrl: string }> {
  if (file.size > SHARE_MAX_FILE_BYTES) {
    throw new Error(
      "This file is too large for a share link (max 24 MB). For big files use Export instead, or pick a shorter/smaller clip."
    );
  }

  const form = new FormData();
  form.append("file", file, file.name || "media");
  form.append(
    "meta",
    JSON.stringify({
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      kind: payload.kind,
      settings: payload.settings,
      animation: payload.animation,
      creator: SHARE_CREATOR,
    })
  );

  let res: Response;
  try {
    res = await fetch("/api/share", { method: "POST", body: form });
  } catch {
    throw new Error(
      "Could not reach the share server. Share links need the KiritoASCII Cloudflare Worker (POST /api/share)."
    );
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) throw new Error(friendlyError(body, res.status));

  const data = body as { id?: string; url?: string };
  if (!data.id || !data.url) throw new Error("The share server returned an unexpected response.");
  return {
    id: data.id,
    url: data.url,
    fullUrl: new URL(data.url, window.location.origin).toString(),
  };
}

/** Download a shared creation (metadata + media file) by its short id. */
export async function fetchSharedCreation(id: string): Promise<SharedCreation> {
  const metaRes = await fetch(`/api/share/${encodeURIComponent(id)}`);
  let metaBody: unknown = null;
  try {
    metaBody = await metaRes.json();
  } catch {
    metaBody = null;
  }
  if (!metaRes.ok) {
    throw new Error(
      metaRes.status === 404
        ? "This share link was not found or has expired (links last 30 days). Ask the sender for a fresh link."
        : friendlyError(metaBody, metaRes.status)
    );
  }
  const meta = metaBody as SharedCreationMeta;

  const mediaRes = await fetch(`/api/share/${encodeURIComponent(id)}/media`);
  if (!mediaRes.ok) throw new Error("The shared file could not be downloaded.");
  const blob = await mediaRes.blob();
  if (blob.size === 0) throw new Error("The shared file is empty.");

  const file = new File([blob], meta.name || "shared-media", {
    type: meta.mimeType || blob.type || "application/octet-stream",
  });
  return { meta, file };
}

/** Read a share id from /s/<id> (preferred) or ?s=<id> / ?share=<id>. */
export function getShareIdFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  const match = window.location.pathname.match(/^\/s\/([A-Za-z0-9_-]{4,64})\/?$/);
  if (match?.[1]) return match[1];
  const params = new URLSearchParams(window.location.search);
  return params.get("s") || params.get("share") || null;
}

export function shareCreationText(url: string, name?: string): string {
  const label = name ? `"${name}" turned into ASCII art` : "I turned this into ASCII art";
  return `${label} with KiritoASCII by @Whosekirito — open it here: ${url}`;
}
