import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Required for some Solana packages that use Node.js built-ins
  },
  webpack: (config) => {
    // Required for @solana/web3.js and related packages
    config.resolve.fallback = {
      ...config.resolve.fallback,
      fs: false,
      path: false,
      os: false,
      crypto: false,
    };
    return config;
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "gateway.pinata.cloud" },
      { protocol: "https", hostname: "ipfs.io" },
      { protocol: "https", hostname: "cloudflare-ipfs.com" },
      { protocol: "https", hostname: "arweave.net" },
    ],
  },
};

export default nextConfig;
