import React from 'react';
import Link from 'next/link';
import BrandLogo from '../brand/BrandLogo';
import { LEGAL_CATEGORIES, LEGAL_DOCUMENTS } from '@/lib/legal/documents';

interface LegalPageProps {
  title: string;
  activeSlug: string;
  children: React.ReactNode;
}

/** Shared shell for public, server-rendered Legal & Policies Center pages (no auth, no client JS). */
export default function LegalPage({ title, activeSlug, children }: LegalPageProps) {
  const updated = LEGAL_DOCUMENTS.find((d) => d.slug === activeSlug)?.updated;
  return (
    <div className="sinc-legal">
      <header className="sinc-legal-header">
        <Link href="/" className="sinc-legal-brand" aria-label="SINC home">
          <BrandLogo variant="lockup" size={32} alt="" />
        </Link>
        <nav aria-label="Legal">
          <Link href="/privacy-policy">Privacy</Link>
          <Link href="/terms-of-service">Terms</Link>
          <Link href="/community-guidelines">Guidelines</Link>
          <Link href="/grievance-policy">Grievance</Link>
        </nav>
      </header>

      <div className="sinc-legal-center">
        <aside className="sinc-legal-sidebar" aria-label="Legal & Policies navigation">
          {LEGAL_CATEGORIES.map((category) => {
            const docs = LEGAL_DOCUMENTS.filter((d) => d.category === category);
            return (
              <div key={category}>
                <p className="sinc-legal-sidebar-title">{category}</p>
                <ul>
                  {docs.map((doc) => (
                    <li key={doc.slug}>
                      <Link
                        href={doc.href}
                        aria-current={activeSlug === doc.slug ? 'page' : undefined}
                      >
                        {doc.shortTitle}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </aside>

        <main id="sinc-main-content" className="sinc-legal-body">
          <details className="sinc-legal-mobile-nav">
            <summary>Legal &amp; Policies Menu</summary>
            <ul>
              {LEGAL_DOCUMENTS.map((doc) => (
                <li key={doc.slug}>
                  <Link
                    href={doc.href}
                    aria-current={activeSlug === doc.slug ? 'page' : undefined}
                  >
                    {doc.shortTitle}
                  </Link>
                </li>
              ))}
            </ul>
          </details>

          <h1>{title}</h1>
          {updated && <p className="sinc-legal-updated">Last updated {updated}</p>}
          {children}
        </main>
      </div>
    </div>
  );
}
