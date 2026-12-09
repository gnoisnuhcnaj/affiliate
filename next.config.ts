import type { NextConfig } from "next";

const deploymentId = process.env.NEXT_DEPLOYMENT_ID?.trim() || undefined;

const nextConfig: NextConfig = {
  ...(deploymentId ? { deploymentId } : {}),
  // Native/embedded DB packages resolve internal assets (wasm, import.meta.url)
  // at runtime and must not be bundled by the server build.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // Production uses PostgreSQL; local databases and recovery copies are not runtime assets.
  outputFileTracingExcludes: {
    "/*": ["./data/**/*"],
  },
};

export default nextConfig;
