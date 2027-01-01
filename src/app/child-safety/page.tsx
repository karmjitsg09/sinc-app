import type { Metadata } from 'next';
import LegalPage from '@/components/legal/LegalPage';
import ChildSafetyContent from '@/components/legal/docs/ChildSafetyContent';

export const metadata: Metadata = { title: 'Child Safety Standards', alternates: { canonical: '/child-safety' } };

export default function ChildSafetyPage() {
  return (
    <LegalPage title="Child Safety Standards" activeSlug="child-safety">
      <ChildSafetyContent />
    </LegalPage>
  );
}
