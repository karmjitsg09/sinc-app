import type { Metadata } from 'next';
import LegalPage from '@/components/legal/LegalPage';
import PrivacyContent from '@/components/legal/docs/PrivacyContent';

export const metadata: Metadata = { title: 'Privacy Policy', alternates: { canonical: '/privacy-policy' } };

export default function PrivacyPolicyPage() {
  return (
    <LegalPage title="Privacy Policy" activeSlug="privacy">
      <PrivacyContent />
    </LegalPage>
  );
}
