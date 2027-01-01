import React from 'react';

export default function DeviceStorageContent() {
  return (
    <>
      <p>
        This notice explains how SINC uses browser storage and mobile secure storage. SINC does <strong>not</strong> use advertising
        cookies, third-party analytics SDKs, or cross-site tracking technologies.
      </p>

      <h2>1. Browser cookies</h2>
      <p>
        SINC&rsquo;s web application does not set custom advertising or analytics cookies via <code>document.cookie</code>. Authentication
        sessions are managed by Supabase Auth using browser storage.
      </p>

      <h2>2. Browser localStorage and sessionStorage (Web)</h2>
      <ul>
        <li>
          <strong>Authentication &amp; session state:</strong> Supabase session tokens and temporary OAuth/terms-acceptance state in{' '}
          <code>sessionStorage</code> so you stay signed in and complete signup flows.
        </li>
        <li>
          <strong>Appearance preference:</strong> your theme choice, Dark Black or System Default, (<code>sinc_theme</code>) in{' '}
          <code>localStorage</code>.
        </li>
        <li>
          <strong>Functional caches:</strong> temporary user-scoped caches in <code>localStorage</code> for profile location lookup, web
          push subscription state, and portfolio sections to improve responsiveness. These are cleared when you sign out or clear browser
          data.
        </li>
      </ul>

      <h2>3. Mobile secure storage (iOS &amp; Android)</h2>
      <p>
        The SINC mobile app stores your authentication session in encrypted device storage (<code>expo-secure-store</code>, restricted to
        this device after first unlock).
      </p>
    </>
  );
}
