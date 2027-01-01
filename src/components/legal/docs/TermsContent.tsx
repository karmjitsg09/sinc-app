import React from 'react';
import Link from 'next/link';

export default function TermsContent() {
  return (
    <>
      <p>
        These Terms of Service (&ldquo;Terms&rdquo;) govern your access to and use of SINC, currently operated as a community/group by{' '}
        <strong>[Legal operator name]</strong> (&ldquo;we&rdquo;, &ldquo;us&rdquo;). By creating an account or using SINC, you agree to these
        Terms and our <Link href="/legal/community-guidelines">Community Guidelines</Link>.
      </p>

      <h2>1. Eligibility</h2>
      <p>
        You must be at least 18 years old and legally capable of entering into a binding agreement to use SINC. By signing up, you confirm
        that you meet this requirement.
      </p>

      <h2>2. Your account</h2>
      <p>
        You must provide accurate information and keep your login credentials secure. You are responsible for all activity under your account.
        Notify us immediately at <a href="mailto:contact@sincommunity.in">contact@sincommunity.in</a> if you suspect unauthorized access.
      </p>

      <h2>3. User-generated content and licence</h2>
      <p>
        You retain ownership of the content you post on SINC. By posting or uploading content, you grant SINC a non-exclusive, worldwide,
        royalty-free licence to host, store, reproduce, display, and distribute that content within the service solely to operate, provide,
        and moderate SINC for you and the people you share it with. You may delete your content or your account at any time.
      </p>

      <h2 id="updates-and-user-generated-content">4. Updates and user-generated content</h2>
      <p>
        Users are responsible for the content they publish on SINC, including updates, images, videos, text and other user-generated
        content.
      </p>
      <p>
        All content must comply with SINC&rsquo;s Terms of Service and <Link href="/community-guidelines">Community Guidelines</Link>. Users
        must not upload or distribute content that is unlawful, abusive, harassing, threatening, misleading, infringing or otherwise
        prohibited under applicable policies and laws.
      </p>
      <p>
        Users can report content they believe violates these guidelines. SINC may review reported content and take appropriate action,
        including removing content, restricting access or taking action against accounts, in accordance with its policies and applicable law.
      </p>
      <p>
        Users should only upload content they have the right to share and must respect other people&rsquo;s privacy and intellectual property.
      </p>

      <h2>5. Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>Violate our <Link href="/legal/community-guidelines">Community Guidelines</Link> or <Link href="/legal/child-safety">Child Safety Standards</Link>.</li>
        <li>Harass, threaten, impersonate, or defraud other members.</li>
        <li>Upload malware, spam, or unlawful, infringing, or synthetically manipulated content intended to deceive or harm.</li>
        <li>Attempt to bypass access controls, scrape data, or access another member&rsquo;s account or private data.</li>
      </ul>

      <h2>6. Intellectual property</h2>
      <p>
        The SINC name, logo, software, design, and non-user content are owned by or licensed to <strong>[Legal operator name]</strong>. You may
        not copy, modify, or distribute our intellectual property without prior written permission.
      </p>

      <h2>7. Moderation and termination</h2>
      <p>
        We may remove content or suspend or terminate accounts that violate these Terms, our Community Guidelines, or applicable law. You may
        stop using SINC and delete your account at any time through Settings.
      </p>

      <h2>8. Disclaimers and limitation of liability</h2>
      <p>
        SINC is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis without warranties of any kind, whether express or
        implied. To the maximum extent permitted by applicable law, <strong>[Legal operator name]</strong> is not liable for any indirect,
        incidental, special, consequential, or punitive damages, or any loss of data or profits arising from your use of SINC.
      </p>

      <h2>9. Governing law and jurisdiction</h2>
      <p>
        These Terms are governed by the laws of India, with the courts of Bengaluru, Karnataka having jurisdiction, subject to any mandatory
        consumer or data protection rights under applicable law.
      </p>

      <h2>10. Changes and contact</h2>
      <p>
        We may update these Terms from time to time and will notify you of material changes. Contact:{' '}
        <strong>[Legal operator name]</strong> (SINC community/group), [Correspondence / registered address]. Email:{' '}
        <a href="mailto:contact@sincommunity.in">contact@sincommunity.in</a>.
      </p>
    </>
  );
}
