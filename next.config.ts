import type { NextConfig } from "next";

const config: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "oqax3ftrhi4czkta.public.blob.vercel-storage.com",
        pathname: "/gamechase/**",
      },
      {
        protocol: "https",
        hostname: "api.gamechase.io",
        pathname: "/storage/v1/object/public/files/gamechase/**",
      },
      {
        protocol: "https",
        hostname: "gamechase.io",
        pathname: "/portraits/**",
      },
    ],
    minimumCacheTTL: 2592000,
  },
  logging: { fetches: { fullUrl: true } },
};
export default config;
