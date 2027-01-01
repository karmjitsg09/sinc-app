import type { MetadataRoute } from 'next';
import { LEGAL_DOCUMENTS } from '@/lib/legal/documents';
import { siteUrl } from '@/lib/site';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  const now = new Date();
  return [
    { url: `${base}/`, lastModified: now, changeFrequency: 'daily', priority: 1 },
    { url: `${base}/login`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${base}/signup`, lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${base}/domains`, lastModified: now, changeFrequency: 'weekly', priority: 0.5 },
    ...LEGAL_DOCUMENTS.map((doc) => ({ url: `${base}${doc.href}`, lastModified: now, changeFrequency: 'yearly' as const, priority: 0.3 })),
  ];
}
