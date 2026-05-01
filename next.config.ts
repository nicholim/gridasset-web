import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  output: "standalone",
  async headers() {
    return [
      {
        // ZK circuit artifacts are content-addressed (wasm + zkey never change
        // for a given circuit version). Cache them for 1 year at the CDN edge.
        source: "/zk/:file*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
  // turbopack: {} tells Next.js 16 (which defaults to Turbopack for `next dev`)
  // that we acknowledge the turbopack config exists and the webpack config below
  // is intentionally for production builds only. Turbopack auto-excludes Node
  // built-ins from browser bundles so no resolveAlias needed here.
  turbopack: {},
  // snarkjs / circomlibjs pull in Node built-ins (fs, crypto, readline) that
  // don't exist in browser bundles. Next's default webpack polyfills some of
  // these; the rest we explicitly null out so the bundler doesn't try to
  // ship them. These libs only use the missing modules on server paths we
  // don't exercise (we call snarkjs from 'use client' code only).
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...(config.resolve.fallback ?? {}),
        fs: false,
        readline: false,
      };
    }
    return config;
  },
};

export default nextConfig;
