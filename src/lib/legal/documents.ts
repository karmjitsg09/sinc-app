export interface LegalDocumentMeta {
  slug: string;
  title: string;
  shortTitle: string;
  category: 'Core Policies' | 'Safety & Community' | 'Data & Technical' | 'Contact & Redressal' | 'About';
  description: string;
  /** Left out for pages that are not a policy. */
  updated?: string;
  href: string;
}

const DECEMBER = '28 December 2026';
const JANUARY = '1 January 2027';

export const LEGAL_DOCUMENTS: LegalDocumentMeta[] = [
  {
    slug: 'privacy',
    title: 'Privacy Policy',
    shortTitle: 'Privacy Policy',
    category: 'Core Policies',
    description: 'What personal data SINC collects, how it is used, who can see it, and your privacy rights.',
    updated: JANUARY,
    href: '/privacy-policy',
  },
  {
    slug: 'terms',
    title: 'Terms of Service',
    shortTitle: 'Terms of Service',
    category: 'Core Policies',
    description: 'Eligibility, account responsibilities, content licensing, acceptable use, intellectual property, and liability.',
    updated: JANUARY,
    href: '/terms-of-service',
  },
  {
    slug: 'community-guidelines',
    title: 'Community Guidelines',
    shortTitle: 'Community Guidelines',
    category: 'Safety & Community',
    description: 'Standards for respectful professional interaction and prohibited content or behaviour on SINC.',
    updated: JANUARY,
    href: '/community-guidelines',
  },
  {
    slug: 'moderation',
    title: 'Content Moderation, Reporting & Appeals',
    shortTitle: 'Moderation & Appeals',
    category: 'Safety & Community',
    description: 'How reporting, blocking, content filtering, enforcement, and appeals work on SINC.',
    updated: JANUARY,
    href: '/content-moderation-policy',
  },
  {
    slug: 'child-safety',
    title: 'Child Safety Standards',
    shortTitle: 'Child Safety Standards',
    category: 'Safety & Community',
    description: 'Zero-tolerance standards against child sexual abuse and exploitation (CSAE/CSAM) and how to report.',
    updated: DECEMBER,
    href: '/child-safety',
  },
  {
    slug: 'copyright',
    title: 'Copyright & Intellectual Property Policy',
    shortTitle: 'Copyright & IP',
    category: 'Safety & Community',
    description: 'What you may share, how to report your work being used without permission, and how to object to a removal.',
    updated: JANUARY,
    href: '/copyright-policy',
  },
  {
    slug: 'data-deletion',
    title: 'Data Deletion & Retention Policy',
    shortTitle: 'Data Deletion & Retention',
    category: 'Data & Technical',
    description: 'How self-service account deletion works, what is removed immediately, and what records are retained.',
    updated: JANUARY,
    href: '/data-deletion-policy',
  },
  {
    slug: 'device-storage',
    title: 'Cookie Policy',
    shortTitle: 'Cookie Policy',
    category: 'Data & Technical',
    description: 'The security cookies SINC uses, what it keeps in your browser or phone, and why.',
    updated: '2 January 2027',
    href: '/cookies-and-device-storage',
  },
  {
    slug: 'cookie-preferences',
    title: 'Cookie Preferences',
    shortTitle: 'Cookie Preferences',
    category: 'Data & Technical',
    description: 'Choose what SINC may keep in this browser.',
    href: '/cookie-preferences',
  },
  {
    slug: 'grievance',
    title: 'Grievance Redressal & Contact',
    shortTitle: 'Grievance & Contact',
    category: 'Contact & Redressal',
    description: 'How to contact SINC or submit a formal grievance under applicable Indian law.',
    updated: DECEMBER,
    href: '/grievance-policy',
  },
  {
    slug: 'about',
    title: 'About SINC',
    shortTitle: 'About SINC',
    category: 'About',
    description: 'What SINC is, who it is for, and how to reach us.',
    href: '/about',
  },
  {
    slug: 'licenses',
    title: 'Open-Source Licences',
    shortTitle: 'Open-Source Licences',
    category: 'About',
    description: 'The open-source software this website is built with.',
    href: '/open-source-licenses',
  },
];

export const LEGAL_CATEGORIES: LegalDocumentMeta['category'][] = [
  'Core Policies',
  'Safety & Community',
  'Data & Technical',
  'Contact & Redressal',
  'About',
];
