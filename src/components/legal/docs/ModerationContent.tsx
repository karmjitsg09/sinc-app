import React from 'react';
import Link from 'next/link';

export default function ModerationContent() {
  return (
    <>
      <p>
        This policy explains how SINC handles content filtering, member reporting, blocking, moderation review, and appeals.
      </p>

      <h2>1. Automated content filtering</h2>
      <p>
        Public text in posts, comments, updates, and domain channels is checked server-side against a list of blocked phrases (covering spam,
        scams, and explicit content). Direct messages are not screened by this phrase filter.
      </p>

      <h2>2. Reporting content and accounts</h2>
      <p>
        Signed-in members can report posts, comments, profiles, direct messages, domain messages, and updates using the in-app Report action.
        Available report categories are:
      </p>
      <ul>
        <li>Spam</li>
        <li>Harassment</li>
        <li>Hate speech</li>
        <li>Violence</li>
        <li>Sexual content</li>
        <li>Self-harm</li>
        <li>Misinformation</li>
        <li>Impersonation</li>
        <li>Intellectual property</li>
        <li>Other</li>
      </ul>
      <p>
        Reports are private to the reporter and rate-limited to prevent abuse. If you delete your account, reports you filed are retained
        without your identity so they can still be reviewed.
      </p>

      <h2>3. Blocking</h2>
      <p>
        You can block any member at any time. Blocking prevents the blocked member from viewing your profile, posts, updates, or sending you
        direct messages.
      </p>

      <h2>4. Review and enforcement</h2>
      <p>
        Reports are reviewed by SINC&rsquo;s moderation team. Depending on the severity and context, we may dismiss a report, warn the
        member, remove the reported content, or suspend the offending account. A report does not always lead to a removal: content that
        follows the <Link href="/community-guidelines">Community Guidelines</Link> stays up.
      </p>

      <h2>5. Appeals and urgent escalation</h2>
      <p>
        If you believe your content was removed or your account was suspended in error, you may request a review by emailing{' '}
        <a href="mailto:contact@sincommunity.in">contact@sincommunity.in</a> from your registered email address with relevant details. For
        child-safety emergencies, see our <Link href="/legal/child-safety">Child Safety Standards</Link>; for formal statutory grievances, see
        our <Link href="/legal/grievance">Grievance Redressal &amp; Contact</Link> page.
      </p>
    </>
  );
}
