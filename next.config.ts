import type { NextConfig } from "next";
import { withCn } from "cn/next";

import { cnBuildOptions } from "./cn.build";
import { STATIC_SECURITY_HEADERS } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // No cacheComponents (PPR): a prerendered static shell carries scripts without the per-request
  // CSP nonce, and browsers block them. See docs/spec/13-deploy.md, notes.
  experimental: {
    serverActions: {
      // The client import sends a file of up to 2 MB (src/features/import/limits.ts) plus the
      // multipart overhead; every other action stays far below. The import checks the size itself.
      bodySizeLimit: "2200kb",
    },
  },
  // Static files skip the proxy; the constant headers reach them from here. The CSP needs a nonce
  // per request and is set by the proxy (src/proxy.ts).
  headers: async () => [
    { source: "/:path*", headers: [...STATIC_SECURITY_HEADERS] },
    // Logo files keep their names between builds (pnpm brand:build), so not "immutable": a day
    // fresh, then served from cache while the browser checks for a new copy.
    {
      source: "/brand/:file*",
      headers: [
        {
          key: "cache-control",
          value: "public, max-age=86400, stale-while-revalidate=2592000",
        },
      ],
    },
  ],
  poweredByHeader: false,
  // The home screen is "Today"; the proxy sends guests on to sign-in.
  redirects: async () => [
    { source: "/", destination: "/today", permanent: false },
  ],
  // Browsers and crawlers still ask for /favicon.ico at the root; the file lives with the logo.
  rewrites: async () => [
    { source: "/favicon.ico", destination: "/brand/favicon.ico" },
  ],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withCn(nextConfig, {
  ...cnBuildOptions,
  content: [...cnBuildOptions.content],
});
