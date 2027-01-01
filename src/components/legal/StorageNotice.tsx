'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { setStorageChoice, useStorageChoice } from '@/lib/storageConsent';

/** Asks once whether optional storage is fine. Only members are asked: nothing optional is kept before logging in. */
export default function StorageNotice() {
  const { isAuthenticated } = useAuth();
  const choice = useStorageChoice();
  const path = usePathname();
  if (!isAuthenticated || choice !== null || path?.startsWith('/admin') || path === '/cookie-preferences') return null;
  return (
    <section className="storage-notice" aria-label="Cookies and storage">
      <p>
        <strong>May SINC keep copies in this browser?</strong>
        They make pages open faster. SINC has no advertising or analytics cookies. <Link href="/cookie-preferences">Cookie preferences</Link>
      </p>
      <div>
        <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => setStorageChoice('necessary')}>Only necessary</button>
        <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => setStorageChoice('all')}>Allow</button>
      </div>
    </section>
  );
}
