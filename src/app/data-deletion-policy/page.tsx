import type { Metadata } from 'next';
import LegalPage from '@/components/legal/LegalPage';
import DataDeletionContent from '@/components/legal/docs/DataDeletionContent';

export const metadata: Metadata = {
  title: 'Data Deletion & Retention Policy',
  alternates: { canonical: '/data-deletion-policy' },
};

export default function DataDeletionPolicyPage() {
  return (
    <LegalPage title="Data Deletion & Retention Policy" activeSlug="data-deletion">
      <DataDeletionContent />
    </LegalPage>
  );
}
