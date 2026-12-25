#!/usr/bin/env python3
"""Deploy KiritoASCII to Cloudflare via the REST API (no wrangler/workerd needed).

Useful on Android/Termux where workerd has no suitable build. On a normal
machine you can also use `wrangler deploy` (see wrangler.jsonc).

What it does:
  1. Finds/creates the KV namespace `kirito-ascii-shares` (share links live here).
  2. Uploads the static export (out/) into KV under `a:<path>` keys.
  3. Uploads worker.js as Worker `kirito-ascii` bound to that KV namespace.
  4. Enables the workers.dev subdomain route and health-checks the site.
  5. Writes the KV id / account id back into wrangler.jsonc placeholders.

Requirements:
  - out/ built:  npm run build
  - CLOUDFLARE_API_TOKEN env var with Workers Scripts Edit + Workers KV Edit.
    Never commit the token.
Usage:
  CLOUDFLARE_API_TOKEN=... python3 scripts/deploy_api.py
Optional env: CLOUDFLARE_ACCOUNT_ID (defaults to the account used by PulseWatch,
or the first account the token can see).
"""
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.parse
import uuid as uuidlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKER_NAME = "kirito-ascii"
KV_TITLE = "kirito-ascii-shares"
DEFAULT_ACCOUNT_ID = "bff513faf2be2975098b726dd1550617"
API = "https://api.cloudflare.com/client/v4"
TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN", "")
if not TOKEN:
    sys.exit("Set CLOUDFLARE_API_TOKEN in the environment (do not commit it).")


def log(msg):
    print(f"[deploy] {msg}", flush=True)


def _curl(method, url, headers, data_bytes=None):
    args = ["curl", "-s", "--max-time", "180", "-X", method, url, "-w", "\n%{http_code}"]
    for k, v in headers.items():
        args += ["-H", f"{k}: {v}"]
    tmp = None
    try:
        if data_bytes is not None:
            tmp = tempfile.NamedTemporaryFile(delete=False, dir=os.environ.get("TMPDIR") or None)
            tmp.write(data_bytes if isinstance(data_bytes, bytes) else str(data_bytes).encode())
            tmp.close()
            args += ["--data-binary", f"@{tmp.name}"]
        out = subprocess.run(args, capture_output=True, timeout=240)
    finally:
        if tmp:
            try:
                os.unlink(tmp.name)
            except OSError:
                pass
    text = out.stdout.decode(errors="replace")
    body_text, _, code_text = text.rpartition("\n")
    try:
        status = int(code_text.strip())
    except ValueError:
        status = 0
    return status, body_text


def api(method, path, body=None, raw_body=None, content_type="application/json"):
    url = f"{API}{path}"
    headers = {"Authorization": f"Bearer {TOKEN}"}
    data = raw_body
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = content_type
    elif raw_body is not None:
        headers["Content-Type"] = content_type
    status, body_text = _curl(method, url, headers, data)
    try:
        parsed = json.loads(body_text or "{}")
    except Exception:
        parsed = {"success": False, "errors": [{"code": status, "message": body_text[:500]}]}
    return status, parsed


def must(status, resp, what):
    if status >= 300 or not resp.get("success", False):
        raise SystemExit(f"FAILED: {what} (HTTP {status}): {resp.get('errors', [])}")
    return resp.get("result")


def multipart(parts):
    boundary = "----KiritoAsciiDeploy" + uuidlib.uuid4().hex
    out = bytearray()
    for name, filename, content, ctype in parts:
        out += f"--{boundary}\r\n".encode()
        disp = f'Content-Disposition: form-data; name="{name}"'
        if filename:
            disp += f'; filename="{filename}"'
        out += f"{disp}\r\nContent-Type: {ctype}\r\n\r\n".encode()
        out += content if isinstance(content, bytes) else str(content).encode()
        out += b"\r\n"
    out += f"--{boundary}--\r\n".encode()
    return bytes(out), f"multipart/form-data; boundary={boundary}"


def resolve_account_id():
    wanted = os.environ.get("CLOUDFLARE_ACCOUNT_ID") or DEFAULT_ACCOUNT_ID
    status, resp = api("GET", "/accounts?per_page=50")
    accounts = must(status, resp, "list accounts") or []
    for acc in accounts:
        if acc.get("id") == wanted:
            return wanted
    if accounts:
        log(f"Default account {wanted} not visible to this token; using {accounts[0].get('id')}.")
        return accounts[0]["id"]
    raise SystemExit("FAILED: token cannot see any Cloudflare account.")


def ensure_kv_namespace(account_id):
    page = 1
    while True:
        status, resp = api(
            "GET",
            f"/accounts/{account_id}/storage/kv/namespaces?per_page=100&page={page}",
        )
        namespaces = must(status, resp, "list KV namespaces") or []
        for ns in namespaces:
            if ns.get("title") == KV_TITLE:
                log(f"KV namespace exists: {ns['id']}")
                return ns["id"]
        info = resp.get("result_info") or {}
        if page >= info.get("total_pages", 1):
            break
        page += 1
    status, resp = api(
        "POST", f"/accounts/{account_id}/storage/kv/namespaces", {"title": KV_TITLE}
    )
    ns = must(status, resp, "create KV namespace")
    log(f"KV namespace created: {ns['id']}")
    return ns["id"]


def _kv_put_one(account_id, kv_id, key, data):
    """Single-key KV put (raw bytes). Used as fallback: some token types
    (cfut_ user tokens) allow single-key PUT but reject the bulk endpoint
    with HTTP 405 'Method not allowed for this authentication scheme'."""
    quoted = urllib.parse.quote(key, safe="")
    status, resp = api(
        "PUT",
        f"/accounts/{account_id}/storage/kv/namespaces/{kv_id}/values/{quoted}",
        raw_body=data,
        content_type="application/octet-stream",
    )
    must(status, resp, f"KV put {key}")


def upload_assets(account_id, kv_id):
    out_dir = ROOT / "out"
    if not (out_dir / "index.html").exists():
        raise SystemExit("FAILED: out/index.html missing — run `npm run build` first.")
    files = sorted(p for p in out_dir.rglob("*") if p.is_file())
    log(f"Uploading {len(files)} static files to KV (a:<path> keys)...")

    entries = []
    total_bytes = 0
    for f in files:
        rel = f.relative_to(out_dir).as_posix()
        data = f.read_bytes()
        entries.append({"key": f"a:{rel}", "value": base64.b64encode(data).decode(), "base64": True})
        total_bytes += len(data)

    # Try the fast bulk endpoint first; fall back to per-key PUTs on 405/403.
    use_bulk = True
    chunk, chunk_bytes = [], 0
    flushed = 0

    def flush(chunk):
        nonlocal use_bulk
        if use_bulk:
            status, resp = api(
                "POST",
                f"/accounts/{account_id}/storage/kv/namespaces/{kv_id}/bulk",
                chunk,
            )
            if status in (403, 405) or not resp.get("success", False):
                log("KV bulk endpoint rejected — falling back to per-key uploads.")
                use_bulk = False
            else:
                return
        for e in chunk:
            _kv_put_one(account_id, kv_id, e["key"], base64.b64decode(e["value"]))

    for e in entries:
        chunk.append(e)
        chunk_bytes += len(e["value"])
        if len(chunk) >= 40 or chunk_bytes >= 3_000_000:
            flush(chunk)
            flushed += len(chunk)
            log(f"  ...{flushed}/{len(entries)} files")
            chunk, chunk_bytes = [], 0
    if chunk:
        flush(chunk)
    log(f"Static assets uploaded ({total_bytes / 1024 / 1024:.1f} MB raw).")
    return {e["key"] for e in entries}


def prune_stale_assets(account_id, kv_id, keep_keys):
    """Best-effort: delete a:* KV keys that are no longer in the build."""
    try:
        stale, cursor = [], None
        while True:
            q = {"prefix": "a:", "limit": "1000"}
            if cursor:
                q["cursor"] = cursor
            status, resp = api(
                "GET",
                f"/accounts/{account_id}/storage/kv/namespaces/{kv_id}/keys?{urllib.parse.urlencode(q)}",
            )
            if status >= 300:
                return
            result = resp.get("result") or []
            for item in result:
                if item.get("name") not in keep_keys:
                    stale.append(item["name"])
            cursor = (resp.get("result_info") or {}).get("cursor")
            if not cursor or not result:
                break
        if stale:
            log(f"Pruning {len(stale)} stale asset keys...")
            for i in range(0, len(stale), 100):
                api(
                    "DELETE",
                    f"/accounts/{account_id}/storage/kv/namespaces/{kv_id}/bulk",
                    {"keys": stale[i : i + 100]},
                )
    except Exception as exc:  # noqa: BLE001 - cleanup must never block a deploy
        log(f"Stale-asset prune skipped ({exc}).")


def upload_worker(account_id, kv_id):
    worker_js = (ROOT / "worker.js").read_bytes()
    metadata = {
        "main_module": "worker.js",
        "compatibility_date": "2025-01-01",
        "bindings": [
            {"type": "kv_namespace", "name": "SHARES", "namespace_id": kv_id},
        ],
    }
    body, ctype = multipart(
        [
            ("metadata", None, json.dumps(metadata), "application/json"),
            ("worker.js", "worker.js", worker_js, "application/javascript+module"),
        ]
    )
    status, resp = api(
        "PUT",
        f"/accounts/{account_id}/workers/scripts/{WORKER_NAME}",
        raw_body=body,
        content_type=ctype,
    )
    must(status, resp, "upload worker script")
    log("Worker script uploaded.")


def ensure_workers_dev(account_id):
    status, resp = api("GET", f"/accounts/{account_id}/workers/subdomain")
    subdomain = None
    if status < 300 and resp.get("success"):
        subdomain = (resp.get("result") or {}).get("subdomain")
    if not subdomain:
        log("No workers.dev subdomain on this account yet; trying to claim 'kiritoascii'...")
        st, rs = api("POST", f"/accounts/{account_id}/workers/subdomain", {"subdomain": "kiritoascii"})
        if st < 300 and rs.get("success"):
            subdomain = (rs.get("result") or {}).get("subdomain") or "kiritoascii"
        else:
            raise SystemExit(
                "FAILED: account has no workers.dev subdomain and claiming one failed "
                f"({rs.get('errors')}). Claim one in the dashboard first "
                "(Workers & Pages -> your account subdomain), then redeploy."
            )
    status, resp = api(
        "POST",
        f"/accounts/{account_id}/workers/scripts/{WORKER_NAME}/subdomain",
        {"enabled": True, "previews_enabled": False},
    )
    must(status, resp, "enable workers.dev subdomain")
    return f"https://{WORKER_NAME}.{subdomain}.workers.dev"


def update_wrangler_config(account_id, kv_id):
    cfg = ROOT / "wrangler.jsonc"
    if not cfg.exists():
        return
    text = cfg.read_text()
    text = re.sub(r'"account_id":\s*"[^"]*"', f'"account_id": "{account_id}"', text)
    text = re.sub(r'"id":\s*"REPLACE_WITH_KV_ID"', f'"id": "{kv_id}"', text)
    cfg.write_text(text)
    log("wrangler.jsonc updated with account/KV ids.")


def main():
    log("Resolving Cloudflare account...")
    account_id = resolve_account_id()
    kv_id = ensure_kv_namespace(account_id)
    keep = upload_assets(account_id, kv_id)
    prune_stale_assets(account_id, kv_id, keep)
    upload_worker(account_id, kv_id)
    url = ensure_workers_dev(account_id)
    update_wrangler_config(account_id, kv_id)

    # Health check (best effort, propagation can take a few seconds)
    for _ in range(3):
        status, body_text = _curl("GET", f"{url}/api/health", {})
        if status == 200 and '"ok": true' in body_text.replace(" ", ""):
            break
    print()
    print(f"KiritoASCII by @Whosekirito is live:")
    print(f"  Site:       {url}")
    print(f"  Share test: POST {url}/api/share  ->  GET {url}/s/<id>")
    print(f"  Health:     {url}/api/health")


if __name__ == "__main__":
    main()
