import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Normally .next. Setting NEXT_DIST_DIR lets a second dev server run beside the first, for testing.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  /*
   * The browser runtimes and models under /vendor, /models and /workers are ~42 MB and only
   * change when a dependency does, so they are cached hard. Headers are checked before the
   * filesystem, so these apply to the files in public/.
   */
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "X-Content-Type-Options", value: "nosniff" }],
      },
      {
        // The admin pages show who is signed in, so nothing may keep a copy of them or put them in a frame.
        source: "/admin/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      {
        source: "/:dir(vendor|models|workers)/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
