import type { MetadataRoute } from 'next';
import { LEGAL_DOCUMENTS } from '@/lib/legal/documents';
import { siteUrl } from '@/lib/site';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/login',
          '/signup',
          ...LEGAL_DOCUMENTS.map((doc) => doc.href),
        ],
        // Signed-in areas render per-user data and have no value in search results.
        disallow: ['/admin', '/api/', '/messages', '/notifications', '/settings', '/saved', '/reels', '/profile/'],
      },
    ],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
