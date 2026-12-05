import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default function config(phase: string): NextConfig {
  const shared: NextConfig = { devIndicators: false, turbopack: { root: process.cwd() } };
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    return {
      ...shared,
      async rewrites() {
        const backend = process.env.INTELPARK_DEV_API || "http://127.0.0.1:8080";
        return ["/health", "/v1/:path*", "/media/:path*", "/demo/:path*"].map((source) => ({ source, destination: `${backend}${source}` }));
      },
    };
  }
  return { ...shared, output: "export" };
}
