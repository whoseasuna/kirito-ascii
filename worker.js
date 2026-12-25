/**
 * KiritoASCII by @Whosekirito — Cloudflare Worker
 *
 * Serves the statically-exported Next.js studio (out/) and powers share links:
 *   POST /api/share            upload media + style -> { id, url: "/s/<id>" }
 *   GET  /api/share/:id        metadata JSON (name, kind, settings, animation)
 *   GET  /api/share/:id/media  the original media bytes
 *   GET  /s/:id                the studio app (loads the shared creation)
 *   GET  /api/health           { ok: true }
 *
 * Static files come from the ASSETS binding when present (normal
 * `wrangler deploy` with wrangler.jsonc), otherwise from KV keys
 * `a:<path>` (used by scripts/deploy_api.py on machines where wrangler /
 * workerd are unavailable). Share data always lives in KV:
 *   share:<id>       metadata JSON
 *   share:<id>:media media bytes
 * Links expire after 30 days via KV expirationTtl.
 */

const SHARE_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const MAX_SHARE_BYTES = 24 * 1024 * 1024; // KV value limit is 25 MiB
const ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const CREATOR = "@Whosekirito";

const MIME_BY_EXT = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  txt: "text/plain; charset=utf-8",
  woff2: "font/woff2",
  woff: "font/woff",
  webp: "image/webp",
  mp4: "video/mp4",
  webm: "video/webm",
};

function mimeFor(path) {
  const ext = (path.split(".").pop() || "").toLowerCase();
  return MIME_BY_EXT[ext] || "application/octet-stream";
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function newId() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let id = "";
  for (const b of bytes) id += ID_ALPHABET[b % ID_ALPHABET.length];
  return id;
}

function isValidId(id) {
  return /^[A-Za-z0-9_-]{4,64}$/.test(id);
}

/** Serve index.html (from ASSETS or KV) with share-friendly meta injected. */
async function serveIndex(env, request, shareMeta) {
  let html = null;
  if (env.ASSETS) {
    const res = await env.ASSETS.fetch(new Request(new URL("/", request.url).toString(), request));
    if (res.ok) html = await res.text();
  }
  if (!html && env.SHARES) {
    html = await env.SHARES.get("a:index.html", "text");
  }
  if (!html) return new Response("KiritoASCII: app assets not deployed yet.", { status: 503 });

  const title = shareMeta
    ? `KiritoASCII by ${CREATOR} — "${String(shareMeta.name || "shared creation").slice(0, 80)}" as ASCII art`
    : `KiritoASCII by ${CREATOR} — Image & Video to ASCII Art`;
  const desc = shareMeta
    ? `A shared ASCII creation made with KiritoASCII by ${CREATOR}. Open the link to view it live — no download needed.`
    : "Turn any image or video into ASCII art in your browser, style it live, then share it with a single link anyone can open.";

  html = html
    .replace(/<title>[^<]*<\/title>/i, `<title>${title.replace(/</g, "")}</title>`)
    .replace(
      "</head>",
      `<meta name="description" content="${desc.replace(/"/g, "&quot;")}">` +
        `<meta property="og:title" content="${title.replace(/"/g, "&quot;")}">` +
        `<meta property="og:description" content="${desc.replace(/"/g, "&quot;")}">` +
        `<meta property="og:type" content="website"></head>`
    );
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
  });
}

async function handleCreateShare(request, env) {
  if (!env.SHARES) return json({ error: "Share storage (KV) is not bound to this Worker." }, 503);

  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "Expected a multipart upload with a file field." }, 400);
  }
  const file = form.get("file");
  if (!file || typeof file === "string") return json({ error: "Missing media file." }, 400);
  if (file.size === 0) return json({ error: "The file is empty." }, 400);
  if (file.size > MAX_SHARE_BYTES) {
    return json(
      { error: "File is too large for a share link (max 24 MB). Use Export for larger files." },
      413
    );
  }

  let metaIn = {};
  try {
    metaIn = JSON.parse(String(form.get("meta") || "{}"));
  } catch {
    metaIn = {};
  }

  const buf = await file.arrayBuffer();
  // Uniqueness: retry on the (already vanishingly unlikely) collision.
  let id = newId();
  for (let i = 0; i < 5; i++) {
    const existing = await env.SHARES.get(`share:${id}`, "text");
    if (!existing) break;
    id = newId();
  }

  const name = String(metaIn.name || file.name || "media").slice(0, 160);
  const mimeType = String(metaIn.mimeType || file.type || "application/octet-stream").slice(0, 120);
  const kind = metaIn.kind === "video" ? "video" : "image";
  const meta = {
    id,
    name,
    mimeType,
    kind,
    sizeBytes: file.size,
    settings: metaIn.settings && typeof metaIn.settings === "object" ? metaIn.settings : undefined,
    animation:
      metaIn.animation && typeof metaIn.animation === "object" ? metaIn.animation : undefined,
    createdAt: new Date().toISOString(),
    creator: CREATOR,
  };

  await env.SHARES.put(`share:${id}:media`, buf, { expirationTtl: SHARE_TTL_SECONDS });
  await env.SHARES.put(`share:${id}`, JSON.stringify(meta), {
    expirationTtl: SHARE_TTL_SECONDS,
  });

  return json({ id, url: `/s/${id}`, expiresInDays: 30 }, 201);
}

async function handleGetShareMeta(env, id) {
  if (!env.SHARES) return json({ error: "Share storage (KV) is not bound." }, 503);
  const text = await env.SHARES.get(`share:${id}`, "text");
  if (!text) return json({ error: "Share link not found or expired." }, 404);
  return new Response(text, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=60",
    },
  });
}

async function handleGetShareMedia(env, id) {
  if (!env.SHARES) return json({ error: "Share storage (KV) is not bound." }, 503);
  const metaText = await env.SHARES.get(`share:${id}`, "text");
  if (!metaText) return json({ error: "Share link not found or expired." }, 404);
  const buf = await env.SHARES.get(`share:${id}:media`, "arrayBuffer");
  if (!buf) return json({ error: "Shared file not found." }, 404);
  let mime = "application/octet-stream";
  try {
    mime = JSON.parse(metaText).mimeType || mime;
  } catch {
    /* keep default */
  }
  return new Response(buf, {
    headers: {
      "Content-Type": mime,
      "Cache-Control": "public, max-age=300",
      "Content-Length": String(buf.byteLength),
    },
  });
}

/** Static asset lookup: ASSETS binding first, then KV `a:<path>` keys. */
async function serveStatic(request, env) {
  const url = new URL(request.url);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";

  if (env.ASSETS) {
    const res = await env.ASSETS.fetch(request);
    if (res.status !== 404) {
      const headers = new Headers(res.headers);
      if (pathname.startsWith("/_next/")) headers.set("Cache-Control", "public, max-age=31536000, immutable");
      return new Response(res.body, { status: res.status, headers });
    }
  }
  if (env.SHARES) {
    const key = `a:${pathname.replace(/^\//, "")}`;
    const buf = await env.SHARES.get(key, "arrayBuffer");
    if (buf) {
      return new Response(buf, {
        headers: {
          "Content-Type": mimeFor(pathname),
          "Cache-Control": pathname.startsWith("/_next/")
            ? "public, max-age=31536000, immutable"
            : "public, max-age=3600",
        },
      });
    }
  }
  // SPA fallback: unknown paths (e.g.)/s/<id> handled earlier) serve the app.
  if (request.method === "GET" && !pathname.includes(".")) {
    return serveIndex(env, request, null);
  }
  return new Response("Not found", { status: 404 });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      if (path === "/api/health" && request.method === "GET") {
        return json({ ok: true, site: "KiritoASCII", creator: CREATOR });
      }
      if (path === "/api/share" && request.method === "POST") {
        return await handleCreateShare(request, env);
      }
      const metaMatch = path.match(/^\/api\/share\/([A-Za-z0-9_-]{4,64})$/);
      if (metaMatch && request.method === "GET") return await handleGetShareMeta(env, metaMatch[1]);
      const mediaMatch = path.match(/^\/api\/share\/([A-Za-z0-9_-]{4,64})\/media$/);
      if (mediaMatch && request.method === "GET") return await handleGetShareMedia(env, mediaMatch[1]);

      const shareMatch = path.match(/^\/s\/([A-Za-z0-9_-]{4,64})\/?$/);
      if (shareMatch && request.method === "GET") {
        let meta = null;
        if (env.SHARES && isValidId(shareMatch[1])) {
          const text = await env.SHARES.get(`share:${shareMatch[1]}`, "text");
          if (text) {
            try {
              meta = JSON.parse(text);
            } catch {
              meta = null;
            }
          }
        }
        return serveIndex(env, request, meta);
      }

      if (path.startsWith("/api/")) return json({ error: "Unknown API route." }, 404);
      return serveStatic(request, env);
    } catch (err) {
      return json({ error: `Worker error: ${err instanceof Error ? err.message : String(err)}` }, 500);
    }
  },
};
