import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Ensure knowledge-base.md is always bundled with serverless/standalone deployments.
  outputFileTracingIncludes: {
    "/api/chat": ["./knowledge-base.md"],
    "/": ["./knowledge-base.md"],
  },
};

export default nextConfig;
