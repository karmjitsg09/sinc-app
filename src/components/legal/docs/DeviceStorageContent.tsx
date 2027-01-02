import React from 'react';
import Link from 'next/link';

export default function DeviceStorageContent() {
  return (
    <>
      <p>
        This policy explains which cookies SINC uses and what it keeps in your browser or on your phone. SINC does <strong>not</strong> use
        advertising cookies, third-party analytics, or cross-site tracking. You can change your choice at any time in{' '}
        <Link href="/cookie-preferences">Cookie Preferences</Link>, also found in Settings.
      </p>

      <h2>1. Cookies</h2>
      <p>SINC sets no cookies for members. Our database provider, Supabase, uses one:</p>
      <ul>
        <li>
          <strong><code>__cf_bm</code> (necessary):</strong> set by Cloudflare on the Supabase address SINC loads its data from. It tells people
          from attacking programs, expires after about 30 minutes without use, and cannot be read by SINC.
        </li>
      </ul>
      <p>
        People on the SINC team also get <code>__Host-sinc_admin</code> (necessary) when they open the team area. It proves that they logged in
        on this website with a code, and expires after 7 days.
      </p>
      <p>If you choose &ldquo;Continue with Google&rdquo;, you visit Google&rsquo;s own pages, where Google&rsquo;s cookies and policies apply.</p>

      <h2>2. Necessary browser storage</h2>
      <p>SINC keeps the following in your browser&rsquo;s <code>localStorage</code> and <code>sessionStorage</code>. Without it SINC does not work, or would forget what you asked for.</p>
      <ul>
        <li><strong>Login:</strong> your Supabase session, so you stay signed in until you sign out.</li>
        <li><strong>Steps in progress:</strong> that you are signing in, ticked the Terms, or want to return to a page. Gone when you close the tab.</li>
        <li><strong>Notices:</strong> that you have read a message about your account. Gone when you close the tab.</li>
        <li><strong>Your settings:</strong> your theme (<code>sinc_theme</code>) and which menus are open or shown.</li>
        <li><strong>Unsaved profile details:</strong> entries that could not be saved to your account, so you do not lose them. Deleted when you sign out.</li>
        <li><strong>Your storage choice:</strong> <code>sinc_storage_consent</code>.</li>
      </ul>

      <h2>3. Optional browser storage</h2>
      <p>Kept only if you allow it. If you choose &ldquo;Only necessary&rdquo;, SINC deletes what is there and adds nothing new.</p>
      <ul>
        <li>
          <strong>Copies of your own profile:</strong> your private details, location, projects, experience, education, certifications and
          achievements, so your pages open faster. Deleted when you sign out.
        </li>
        <li><strong>Shapes of pictures:</strong> the width and height of pictures you have seen (<code>sinc_media_ratios</code>), so posts do not jump while loading.</li>
      </ul>

      <h2>4. Notifications</h2>
      <p>
        If you turn on notifications, your browser installs a small program (a service worker) that receives them, and keeps the subscription
        itself. Turning notifications off in Settings ends it.
      </p>

      <h2>5. Mobile secure storage (iOS &amp; Android)</h2>
      <p>
        The SINC mobile app stores your authentication session in encrypted device storage (<code>expo-secure-store</code>, restricted to
        this device after first unlock).
      </p>

      <h2>6. Deleting everything</h2>
      <p>
        You can delete cookies and stored data for SINC in your browser&rsquo;s settings at any time. You are then signed out and asked for your
        choice again.
      </p>
    </>
  );
}
