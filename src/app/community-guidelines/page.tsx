import type { Metadata } from 'next';
import LegalPage from '@/components/legal/LegalPage';
import CommunityGuidelinesContent from '@/components/legal/docs/CommunityGuidelinesContent';

export const metadata: Metadata = { title: 'Community Guidelines', alternates: { canonical: '/community-guidelines' } };

export default function CommunityGuidelinesPage() {
  return (
    <LegalPage title="Community Guidelines" activeSlug="community-guidelines">
      <CommunityGuidelinesContent />
    </LegalPage>
  );
}
