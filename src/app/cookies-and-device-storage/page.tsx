import type { Metadata } from 'next';
import LegalPage from '@/components/legal/LegalPage';
import DeviceStorageContent from '@/components/legal/docs/DeviceStorageContent';

export const metadata: Metadata = {
  title: 'Cookie Policy',
  alternates: { canonical: '/cookies-and-device-storage' },
};

export default function CookiesAndDeviceStoragePage() {
  return (
    <LegalPage title="Cookie Policy" activeSlug="device-storage">
      <DeviceStorageContent />
    </LegalPage>
  );
}
