import type { Metadata } from 'next';
import Link from 'next/link';
import { TEAM_CONTACT_EMAIL } from '@sinc/shared';
import LegalPage from '@/components/legal/LegalPage';

export const metadata: Metadata = { title: 'Copyright & Intellectual Property Policy', alternates: { canonical: '/copyright-policy' } };

const mail = <a href={`mailto:${TEAM_CONTACT_EMAIL}`}>{TEAM_CONTACT_EMAIL}</a>;

export default function CopyrightPolicyPage() {
  return (
    <LegalPage title="Copyright & Intellectual Property Policy" activeSlug="copyright">
      <p>
        This policy applies to everything members share on SINC, including posts, updates, images, videos and profile content. It adds to our{' '}
        <Link href="/terms-of-service">Terms of Service</Link> and <Link href="/community-guidelines">Community Guidelines</Link>.
      </p>

      <h2>1. What you may share</h2>
      <p>
        Share work you made yourself, or that you have permission to share. Naming the author is good practice, but it does not replace
        permission. You keep the rights to your own work.
      </p>

      <h2>2. Report a use of your work</h2>
      <p>If someone on SINC uses your work, trademark or design without permission, you can:</p>
      <ul>
        <li>use <strong>Report</strong> in the menu of the post, update, comment or profile, and choose <strong>Copyright or trademark</strong>; or</li>
        <li>write to {mail}, also if you have no SINC account.</li>
      </ul>
      <p>So that we can find and judge it, please include:</p>
      <ul>
        <li>a link to the content on SINC;</li>
        <li>what your work is, and where the original can be seen;</li>
        <li>whether you own the rights or act for the owner; and</li>
        <li>your name and how we can reach you.</li>
      </ul>

      <h2>3. What happens then</h2>
      <p>
        We review the report. We may ask for more information, remove the content, or leave it up if it does not appear to infringe. We may
        restrict accounts that infringe repeatedly. Please only report what you believe in good faith is an infringement.
      </p>

      <h2>4. If your content was removed</h2>
      <p>
        If you think that was a mistake, for example because you have permission, write to {mail} from your registered email address and
        explain why. See also <Link href="/content-moderation-policy">Moderation &amp; Appeals</Link>.
      </p>
    </LegalPage>
  );
}
