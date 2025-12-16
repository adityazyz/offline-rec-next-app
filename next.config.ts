import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Disable caching in development
  ...(process.env.NODE_ENV === 'development' && {
    headers: async () => [
      {
        source: '/api/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store, must-revalidate' },
        ],
      },
    ],
  }),
}

export default nextConfig;
