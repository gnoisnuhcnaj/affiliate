import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native/embedded DB packages resolve internal assets (wasm, import.meta.url)
  // at runtime and must not be bundled by the server build.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // Production uses PostgreSQL; local databases and recovery copies are not runtime assets.
  outputFileTracingExcludes: {
    "/*": ["./data/**/*"],
  },
};

export default nextConfig;
