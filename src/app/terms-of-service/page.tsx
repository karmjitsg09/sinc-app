import type { Metadata } from 'next';
import LegalPage from '@/components/legal/LegalPage';
import TermsContent from '@/components/legal/docs/TermsContent';

export const metadata: Metadata = { title: 'Terms of Service', alternates: { canonical: '/terms-of-service' } };

export default function TermsOfServicePage() {
  return (
    <LegalPage title="Terms of Service" activeSlug="terms">
      <TermsContent />
    </LegalPage>
  );
}
