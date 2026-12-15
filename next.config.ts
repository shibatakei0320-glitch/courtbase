import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // 48Kテニススクールは Cloudflare（tennis-school.48k.workers.dev）経由でも開けるようにする
  experimental: {
    serverActions: {
      allowedOrigins: ["tennis-school.48k.workers.dev", ...(process.env.EXTRA_ORIGINS ?? "").split(",").filter(Boolean)],
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};
export default nextConfig;
