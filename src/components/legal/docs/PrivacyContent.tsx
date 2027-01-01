import React from 'react';
import Link from 'next/link';

export default function PrivacyContent() {
  return (
    <>
      <p>
        This Privacy Policy explains what personal information SINC (&ldquo;we&rdquo;, &ldquo;us&rdquo;), currently operated as a
        community/group by <strong>[Legal operator name]</strong>, collects when you use the SINC website and the SINC mobile applications for
        Android and iOS, how we use and protect it, and what choices you have.
      </p>

      <h2>1. Information you give us</h2>
      <ul>
        <li>
          <strong>Account and consent:</strong> your name, email address, and password. Passwords are stored only as a salted hash by our
          authentication provider (Supabase Auth). We also record the timestamp when you confirm that you are 18 or older and agree to our{' '}
          <Link href="/legal/terms">Terms of Service</Link> and this Privacy Policy. You cannot currently change your account email address
          directly in-app.
        </li>
        <li>
          <strong>Profile and portfolio:</strong> information you choose to add, such as a headline, bio, profile photo, skills, domains,
          experience, education, projects, certifications, achievements, and external links.
        </li>
        <li>
          <strong>User-generated content:</strong> posts, comments, likes, saved posts, post shares, stories (updates), and messages you send in
          direct conversations or domain channels, along with media or file attachments you upload.
        </li>
        <li>
          <strong>Private details (optional):</strong> phone number, date of birth, gender, and detailed address fields if you choose to enter
          them. These are stored in a private table accessible only to you, except your city, state, country, and place name, which you can
          choose in Settings to show to everyone (on public profiles), to accepted followers, or only to yourself.
        </li>
        <li>
          <strong>Verification and safety records:</strong> your requests for the verified badge, answers you send us about them and our
          decisions, content reports you file, or grievances you send to us. If you ask for the badge, or switch on that a request is sent when
          your profile is complete, the SINC team reviews your name, photo, headline, bio, profession, skills, domains and links, even if your
          profile is private. They see that you filled in a location, not where it is.
        </li>
      </ul>

      <h2>2. Information collected automatically</h2>
      <ul>
        <li>
          <strong>Cookies, session and device storage:</strong> one security cookie, and authentication tokens and app state stored in browser{' '}
          <code>localStorage</code> and <code>sessionStorage</code> on the web, and in encrypted device storage (<code>expo-secure-store</code>)
          on mobile. Copies that only make pages faster are kept if you allow it. See our{' '}
          <Link href="/cookies-and-device-storage">Cookie Policy</Link> and <Link href="/cookie-preferences">Cookie Preferences</Link>.
        </li>
        <li>
          <strong>Settings:</strong> your theme, privacy choices and the kinds of notifications you want, saved to your account.
        </li>
        <li>
          <strong>Link previews:</strong> when a message contains a link, our server opens that page to show its title and picture. The other
          website sees our server, not you.
        </li>
        <li>
          <strong>Web push notifications:</strong> on the web, if you enable push notifications, we store your browser push subscription
          (endpoint, public keys, and user agent) so we can deliver notifications. Mobile push notifications are not currently implemented.
        </li>
        <li>
          <strong>Approximate location lookup (web):</strong> only if you explicitly choose &ldquo;use my location&rdquo; when editing your
          profile on the web, your browser requests your coordinates and sends them to OpenStreetMap Nominatim to suggest an address.
        </li>
      </ul>
      <p>SINC does not use advertising trackers, third-party analytics SDKs, or advertising cookies, and does not sell your personal information.</p>

      <h2>3. Who can see your information</h2>
      <ul>
        <li>
          <strong>Public vs. private profiles:</strong> core profile details and posts are visible to signed-in members (excluding blocked
          accounts), or only to accepted followers if you set your profile to private. Structured resume/portfolio sections (projects,
          experience, education, certifications, and achievements) on public profiles may also be viewed without signing in.
        </li>
        <li>
          <strong>Post media:</strong> images and videos attached to posts are stored in a private bucket. SINC creates links to them that
          work for a limited time, only for people who may see the post. Photos in posts are uploaded as they are, which can include details
          your camera saved in the file, such as the place.
        </li>
        <li>
          <strong>Stories (updates):</strong> visible for 24 hours to members who can view your profile, never to blocked members. Story media
          is stored in a private bucket and served via short-lived signed URLs. Story authors can see who viewed their story.
          Photos in stories made on the web are redrawn on your device first, which leaves out the details your camera saved.
        </li>
        <li>
          <strong>Direct messages &amp; attachments:</strong> visible only to participants of the conversation. Chat attachments are stored in a
          private bucket.
        </li>
        <li>
          <strong>Domain channels:</strong> visible to signed-in members who have not blocked or been blocked by the author.
        </li>
        <li>
          <strong>Private details &amp; saved posts:</strong> not shown to other members, except the parts you choose to show.
        </li>
        <li>
          <strong>The SINC team:</strong> authorized team members can look up your account, including your email address, and review content that
          was reported, to answer requests, keep SINC safe and decide about reports.
        </li>
      </ul>

      <h2>4. Service providers</h2>
      <ul>
        <li><strong>Supabase:</strong> database, authentication, file storage, realtime messaging, and edge functions.</li>
        <li><strong>Vercel:</strong> website hosting.</li>
        <li><strong>Resend:</strong> sends account emails, such as confirming your address or resetting your password.</li>
        <li><strong>Your browser&rsquo;s push service:</strong> delivers web push notifications, only if you turn them on.</li>
        <li><strong>Google:</strong> only if you choose &ldquo;Continue with Google&rdquo; to sign in on the web.</li>
        <li><strong>OpenStreetMap Nominatim:</strong> optional address lookup on the web when you choose &ldquo;use my location&rdquo;.</li>
      </ul>

      <h2>5. Retention and account deletion</h2>
      <p>
        We retain your information while your account is active. Expired stories are purged automatically on an hourly schedule unless an open
        report about them is under review. You can delete your account at any time in Settings; see our{' '}
        <Link href="/legal/data-deletion">Data Deletion &amp; Retention Policy</Link> for full details on what is deleted immediately and what
        anonymized or system records remain.
      </p>

      <h2>6. Your rights and choices</h2>
      <p>
        Subject to applicable law (including the Digital Personal Data Protection Act, 2023 as its provisions come into force), you may request
        access to, correction of, or deletion of your personal data, or raise a grievance by contacting us at{' '}
        <a href="mailto:contact@sincommunity.in">contact@sincommunity.in</a>. See our{' '}
        <Link href="/legal/grievance">Grievance Redressal &amp; Contact</Link> page.
      </p>

      <h2>7. Children</h2>
      <p>SINC is intended only for individuals aged 18 and over. We do not knowingly collect personal information from anyone under 18.</p>

      <h2>8. Contact</h2>
      <p>
        <strong>[Legal operator name]</strong> (SINC community/group), [Correspondence / registered address]. Email:{' '}
        <a href="mailto:contact@sincommunity.in">contact@sincommunity.in</a>.
      </p>
    </>
  );
}
