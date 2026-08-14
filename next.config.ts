import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native/embedded DB packages resolve internal assets (wasm, import.meta.url)
  // at runtime and must not be bundled by the server build.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
};

export default nextConfig;
