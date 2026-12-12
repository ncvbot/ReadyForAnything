import type { NextConfig } from "next";

// STATIC_EXPORT=1 builds a static demo for Firebase Hosting (out/): the /api
// route handlers (*.ts) are left out and the mock runs in the browser instead.
const staticExport = process.env.STATIC_EXPORT === "1";

const nextConfig: NextConfig = staticExport
  ? {
      output: "export",
      pageExtensions: ["tsx"],
      images: { unoptimized: true },
      env: { NEXT_PUBLIC_STATIC_DEMO: "1" },
    }
  : {
      cacheComponents: true,
      partialPrefetching: true,
    };

export default nextConfig;
