import React from 'react';
import Link from 'next/link';

export default function CommunityGuidelinesContent() {
  return (
    <>
      <p>
        SINC is a professional community for people aged 18 and over. These Community Guidelines apply to all profiles, posts, comments,
        updates, images, videos, direct messages, and domain channels. They are part of our <Link href="/terms-of-service">Terms of Service</Link>.
      </p>

      <h2>1. Respectful conduct</h2>
      <p>
        Engage constructively. Disagreements on ideas or work are welcome; personal attacks and abuse are not.
      </p>

      <h2>2. Harassment and bullying</h2>
      <p>
        Do not threaten, stalk, intimidate, humiliate, or repeatedly target anyone, and do not encourage others to do so.
      </p>

      <h2>3. Hate and discriminatory content</h2>
      <p>
        Do not post content that incites hatred or discriminates against individuals or groups, for example because of their religion, caste,
        ethnicity, nationality, disability, gender, or sexual orientation.
      </p>

      <h2>4. Violent, sexual, and illegal content</h2>
      <ul>
        <li>Do not promote violence or self-harm, or post graphic violence.</li>
        <li>Do not post sexual content or non-consensual intimate imagery.</li>
        <li>Do not use SINC for anything unlawful, such as selling illegal goods or services or planning a crime.</li>
      </ul>

      <h2>5. Zero tolerance for child sexual abuse and exploitation</h2>
      <p>
        SINC has zero tolerance for child sexual abuse and exploitation (CSAE) or child sexual abuse material (CSAM). See our{' '}
        <Link href="/child-safety">Child Safety Standards</Link>.
      </p>

      <h2>6. Spam and misleading activity</h2>
      <p>
        Do not impersonate another person or organization, run scams, distribute spam or malware, or use automated tools to abuse the
        platform. Do not publish deceptive synthetically generated media (deepfakes), and do not present false information as fact in order to
        mislead people.
      </p>

      <h2>7. Copyright and intellectual property</h2>
      <p>
        Only share content you have the right to share. Respect copyright, trademarks, and other intellectual property rights. See our{' '}
        <Link href="/copyright-policy">Copyright &amp; Intellectual Property Policy</Link>.
      </p>

      <h2>8. Privacy and personal information</h2>
      <p>
        Do not share another person&rsquo;s private or confidential information (such as phone numbers, addresses, or private messages) without
        their permission. Ask before you post a photo or video in which someone can be recognized.
      </p>

      <h2>9. Reporting and moderation</h2>
      <p>
        You can report posts, comments, updates, messages, and profiles with the Report action in the app, or by emailing{' '}
        <a href="mailto:contact@sincommunity.in">contact@sincommunity.in</a>. Our team reviews reports and decides based on these Guidelines. Not
        every report leads to a removal. Other members are not told who reported them.
      </p>

      <h2>10. Enforcement and account restrictions</h2>
      <p>
        If content or behaviour breaks these Guidelines, we may send a warning, remove the content, or suspend the account for a time or
        permanently, depending on how serious it is and whether it happened before. If you think a decision is wrong, you can ask for a review.
        See our <Link href="/content-moderation-policy">Content Moderation, Reporting &amp; Appeals Policy</Link>.
      </p>
    </>
  );
}
