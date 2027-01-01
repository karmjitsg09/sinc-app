/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  typescript: {
    ignoreBuildErrors: false,
  },
  // Avatars and post media are user-uploaded to Supabase Storage and rendered with <img>;
  // static brand assets are small. Keep the image optimizer off until media moves to next/image.
  images: {
    unoptimized: true,
  },
  // The shared package is TypeScript source consumed via the @sinc/shared path alias.
  transpilePackages: ['@sinc/shared'],
  // Links to updates said /story/ before. Chats and installed phone apps still send those.
  redirects: async () => [{ source: '/story/:id', destination: '/update/:id', permanent: true }],
};

export default nextConfig;
