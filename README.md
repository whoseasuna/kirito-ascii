# KiritoASCII — by @Whosekirito

**Turn any image or video into ASCII art, then share it with one link.**

KiritoASCII is a copy (made without forking) of
[`ganeshkaity/ASCII-ART-WEBSITE`](https://github.com/ganeshkaity/ASCII-ART-WEBSITE),
rebranded and extended by **@Whosekirito**: new name, `@Whosekirito` watermark
(always on, in preview and every export), and **shareable links** — instead of
only exporting/downloading a video, hit **Share link**, copy the special URL
(`…/s/<id>`), and anyone who opens it sees your exact creation (same media,
same ASCII style) live in the studio.

- Site name: **KiritoASCII**
- Watermark & credit: **@Whosekirito**
- Hosting: **Cloudflare Worker + KV** (static studio + share-link API)

## How sharing works

1. Load an image/video, style it (presets, colors, animation, text overlays…).
2. Tap **Share link** (top bar, orange button — shortcut `S`).
3. The file (images/videos up to 24 MB) and its style settings are uploaded to
   Cloudflare KV; you get a short link like `https://kirito-ascii.<subdomain>.workers.dev/s/aB3xK9…`.
4. Send that link anywhere (WhatsApp, Telegram, Instagram…). Whoever opens it
   lands on the studio with your media + style already loaded. Links last
   **30 days**. The `@Whosekirito` watermark is always visible.

## Text / Name ASCII

Tap **Text** (top bar, or `T`) — no photo/video needed:

- Ready-made messages: **Happy Birthday**, **I Love You**, Congratulations, Thank You, Welcome, Happy New Year, Miss You, Proud of You — or type any name/message.
- **Select ASCII characters**: Block `█▓▒░`, Classic `#@%`, Dots, Stars, Hearts, or your own custom characters.
- Border frame + text color options, live preview.
- **Copy ASCII**, download **.TXT** or **PNG** (with the `@Whosekirito` watermark), or **Copy share link** — the link (`/?t=…`) carries the design in the URL itself, so anyone who opens it sees your exact text ASCII. No upload needed.

Editing/rendering still happens 100% on-device in the browser. Nothing is
uploaded unless you tap **Share link**. Export (PNG / TXT / video download) is
still available from the **Export** button.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000  (studio only; share links need the Worker)
```

## Deploy to Cloudflare

You need a Cloudflare API token with **Workers Scripts Edit** and
**Workers KV Storage Edit** permissions (My Profile → API Tokens → Create Token).

```bash
npm run build                                  # static export to out/
CLOUDFLARE_API_TOKEN=xxxx npm run deploy:cf    # scripts/deploy_api.py (Termux-friendly)
```

That creates the `kirito-ascii-shares` KV namespace, uploads the static site +
`worker.js`, enables the `workers.dev` URL, and prints your live link, e.g.
`https://kirito-ascii.<your-subdomain>.workers.dev`.

On a normal machine you can also deploy with Wrangler after the first deploy
fills in `wrangler.jsonc`:

```bash
npx wrangler deploy
```

Redeploys: rebuild and run `npm run deploy:cf` again (idempotent).

## Worker routes

| Route | What |
| --- | --- |
| `POST /api/share` | multipart `file` + `meta` JSON → `{ id, url: "/s/<id>" }` |
| `GET /api/share/:id` | metadata JSON for a shared creation |
| `GET /api/share/:id/media` | the shared media bytes |
| `GET /s/:id` | studio app with the shared creation loaded |
| `GET /api/health` | `{ ok: true }` |

## Credits

- Original studio: `ganeshkaity/ASCII-ART-WEBSITE` (copied, not forked)
- KiritoASCII branding, `@Whosekirito` watermark, share-link system & Cloudflare hosting: **@Whosekirito**
