import type { Metadata } from 'next';
import Link from 'next/link';
import { BRAND, TEAM_CONTACT_EMAIL } from '@sinc/shared';
import LegalPage from '@/components/legal/LegalPage';

export const metadata: Metadata = { title: 'About SINC', alternates: { canonical: '/about' } };

export default function AboutPage() {
  return (
    <LegalPage title="About SINC" activeSlug="about">
      <p>{BRAND.description}</p>

      <h2>What you can do here</h2>
      <ul>
        <li>Share posts and updates with photos, videos, links and code, each under a topic so the right people find them.</li>
        <li>Show your projects, experience, education and achievements on your profile.</li>
        <li>Join domain communities and talk in their channels.</li>
        <li>Follow people and message them directly.</li>
      </ul>

      <h2>How we treat your data</h2>
      <p>
        SINC has no advertising and no analytics trackers, and does not sell personal information. The{' '}
        <Link href="/privacy-policy">Privacy Policy</Link> explains what is stored and who can see it.
      </p>

      <h2>Contact</h2>
      <p>
        Questions, problems and ideas: <a href={`mailto:${TEAM_CONTACT_EMAIL}`}>{TEAM_CONTACT_EMAIL}</a>. For a formal complaint, see{' '}
        <Link href="/grievance-policy">Grievance Redressal &amp; Contact</Link>.
      </p>
    </LegalPage>
  );
}
