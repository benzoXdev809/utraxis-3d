import path from "node:path";
import type { NextConfig } from "next";

const isDesktop = process.env.NEXT_PUBLIC_DESKTOP === "1";

/** Sent with every page of the website */
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The editor is not meant to be framed by other sites; the engine is what gets embedded
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  transpilePackages: ["utraxis3d"],
  // Skips the parts of the panels that a change does not touch
  reactCompiler: true,
  // Other lockfiles higher up on the disk must not be mistaken for the root
  turbopack: {
    root: path.resolve(import.meta.dirname, "../.."),
    rules: { "**/@ffmpeg/ffmpeg/dist/esm/classes.js": { loaders: ["./ffmpeg-loader.cjs"] } },
  },
  poweredByHeader: false,
  // The desktop app has no server: static files only, without the API routes
  ...(isDesktop
    ? { output: "export", pageExtensions: ["tsx"] }
    // Pages that only the website has end in .web.tsx
    : { pageExtensions: ["web.tsx", "tsx", "ts"], headers: async () => [{ source: "/:path*", headers: SECURITY_HEADERS }] }),
};

export default nextConfig;
