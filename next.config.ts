import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Static export: the whole studio is served by the Cloudflare Worker
  // (worker.js) from out/ — see wrangler.jsonc / scripts/deploy_api.py.
  output: "export",
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
