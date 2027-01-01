import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage from '@/components/legal/LegalPage';
import StoragePreferences from '@/components/legal/StoragePreferences';

export const metadata: Metadata = { title: 'Cookie Preferences', alternates: { canonical: '/cookie-preferences' } };

export default function CookiePreferencesPage() {
  return (
    <LegalPage title="Cookie Preferences" activeSlug="cookie-preferences">
      <p>Choose what SINC may keep in this browser. The choice counts for this browser only, and you can change it here at any time.</p>
      <StoragePreferences />
      <p>The <Link href="/cookies-and-device-storage">Cookie Policy</Link> lists everything by name.</p>
    </LegalPage>
  );
}
