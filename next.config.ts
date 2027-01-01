import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The pages that used to be named after a "plan" keep working at their old addresses.
  async redirects() {
    return [
      { source: '/plan', destination: '/pay', permanent: true },
      { source: '/plans-and-privacy', destination: '/pay-and-privacy', permanent: true },
    ];
  },
};

export default nextConfig;
