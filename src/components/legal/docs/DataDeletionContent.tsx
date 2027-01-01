import React from 'react';
import Link from 'next/link';

export default function DataDeletionContent() {
  return (
    <>
      <p>
        This policy explains how you can delete your content or your entire SINC account, what is removed immediately, and what limited
        records may remain.
      </p>

      <h2>1. Self-service account deletion</h2>
      <p>
        You can delete your account yourself at any time in <strong>Settings</strong> (<em>Account</em> on the web;{' '}
        <em>Danger zone</em> in the mobile apps) by typing <code>DELETE</code> to confirm.
      </p>

      <h2>2. What is deleted immediately</h2>
      <p>When you confirm account deletion, our deletion service runs immediately and synchronously to remove:</p>
      <ul>
        <li>Your authentication account and login credentials.</li>
        <li>Your profile, resume/portfolio sections, and private details (email, phone, date of birth, gender, address/coordinates).</li>
        <li>Your posts, comments, likes, saved posts, shares, updates, update views, follows, blocks, notifications, and push subscriptions.</li>
        <li>Messages you sent, your conversation memberships, reactions, and presence status.</li>
        <li>All files you uploaded to SINC storage (profile photos, post media, update media, and chat attachments).</li>
      </ul>

      <h2>3. What is retained and why</h2>
      <ul>
        <li>
          <strong>Content reports:</strong> reports you filed or that were filed about your content are retained for safety and moderation
          review, with your user identity disconnected (<code>NULL</code>).
        </li>
        <li>
          <strong>Other members&rsquo; messages:</strong> in direct conversations, messages sent by other participants remain visible to them.
        </li>
        <li>
          <strong>System logs and backups:</strong> our account-deletion edge function logs the deletion event with your internal user ID for
          operational auditing. Standard database and storage backups managed by our infrastructure provider (Supabase) may retain encrypted
          snapshots for <strong>[backup retention period to be confirmed by owner]</strong> before expiring.
        </li>
      </ul>

      <h2>4. Individual content deletion</h2>
      <p>
        You can delete individual posts, comments, updates, and uploaded media at any time without deleting your account. Expired updates
        are also purged automatically on an hourly schedule unless an open report about them is under review.
      </p>

      <h2>5. Requesting assistance</h2>
      <p>
        If you cannot sign in to delete your account yourself, email{' '}
        <a href="mailto:contact@sincommunity.in">contact@sincommunity.in</a> from your registered email address and we will process your
        deletion request within <strong>[30 days — confirm SLA]</strong>. See also our{' '}
        <Link href="/legal/grievance">Grievance Redressal &amp; Contact</Link> page.
      </p>
    </>
  );
}
