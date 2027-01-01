import React from 'react';
import { ChevronDown, Copy, Mail } from 'lucide-react';
import { TEAM_CONTACT_EMAIL } from '@sinc/shared';
import { useToast } from '../../context/ToastContext';
import { LinkRow, SettingsGroup, SettingsRow } from './SettingsParts';

const QUESTIONS = [
  { q: 'How do I share an update?', a: 'On Home, choose Create update. Pick a photo or video, edit it, choose a topic and publish. It disappears by itself after 24 hours.' },
  { q: 'Why do I have to choose a topic?', a: 'Topics bring your post to people who are interested in it. Members can filter Home and Search by topic.' },
  { q: 'Who can see my posts?', a: 'You choose Everyone or Followers for each post. If your account is private, only followers you approved see your posts.' },
  { q: 'How do I change my name, picture or username?', a: 'Open Settings, then Account, and choose Edit profile.' },
  { q: 'How do I block someone?', a: 'Choose Block on their profile or in the menu on one of their posts. You can undo it in Settings, under Privacy.' },
  { q: 'I get no notifications. What can I do?', a: 'Open Notifications in Settings and turn them on for this browser, then send a test. If your browser blocks them, allow them in its site settings.' },
  { q: 'How do I delete my account?', a: 'Open Settings, then Account, and choose Delete my account at the bottom. It cannot be undone.' },
];

const mailto = (subject: string, body = '') => `mailto:${TEAM_CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}${body && `&body=${encodeURIComponent(body)}`}`;

export default function HelpSection() {
  const toast = useToast();
  const problem = mailto('Problem with SINC', `What happened?\n\nWhat did you expect?\n\n\nBrowser: ${navigator.userAgent}`);

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(TEAM_CONTACT_EMAIL);
      toast.success('Email address copied');
    } catch {
      toast.error(`Your browser did not allow copying. The address is ${TEAM_CONTACT_EMAIL}.`);
    }
  };

  return (
    <>
      <SettingsGroup title="Common questions">
        {QUESTIONS.map(({ q, a }) => (
          <details key={q} className="settings-question">
            <summary>
              <span>{q}</span>
              <ChevronDown size={18} aria-hidden="true" />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </SettingsGroup>

      <SettingsGroup title="Contact the SINC team" text="These buttons open your email app.">
        <SettingsRow label="Contact support" text={TEAM_CONTACT_EMAIL}>
          <div className="settings-actions">
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={copyAddress}>
              <Copy size={15} aria-hidden="true" />
              <span>Copy address</span>
            </button>
            <a className="sinc-btn sinc-btn-secondary" href={mailto('Question about SINC')}>
              <Mail size={15} aria-hidden="true" />
              <span>Write to us</span>
            </a>
          </div>
        </SettingsRow>
        <SettingsRow label="Report a problem" text="Something does not work. The email already names your browser, which helps us find the cause.">
          <a className="sinc-btn sinc-btn-secondary" href={problem}>Report a problem</a>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Report content" text="Open the menu on a post, comment, update, message or profile and choose Report. Our team reviews it, and the member is not told who reported them.">
        <LinkRow label="What happens after a report" href="/content-moderation-policy" />
        <LinkRow label="Formal complaints" href="/grievance-policy" />
      </SettingsGroup>
    </>
  );
}
