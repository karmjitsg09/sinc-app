import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, ChevronRight, CircleHelp, Palette, Scale, Shield, User } from 'lucide-react';
import AccountSection from '../components/settings/AccountSection';
import AppearanceSection, { type MenuChoices } from '../components/settings/AppearanceSection';
import HelpSection from '../components/settings/HelpSection';
import LegalSection from '../components/settings/LegalSection';
import NotificationsSection from '../components/settings/NotificationsSection';
import PrivacySection from '../components/settings/PrivacySection';
import { pushRoute, replaceRoute } from '../lib/routeUtils';

const SECTIONS = [
  { id: 'account', label: 'Account', text: 'Profile, email, password', icon: User },
  { id: 'privacy', label: 'Privacy', text: 'Who sees what, blocked accounts', icon: Shield },
  { id: 'notifications', label: 'Notifications', text: 'What reaches this device', icon: Bell },
  { id: 'appearance', label: 'Appearance', text: 'Theme and menus', icon: Palette },
  { id: 'help', label: 'Help & support', text: 'Answers and contact', icon: CircleHelp },
  { id: 'legal', label: 'Legal & policies', text: 'Terms, privacy, cookies', icon: Scale },
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];

/** The open section is part of the address (/settings?section=privacy), so it can be linked to and Back works. */
const sectionInAddress = (): SectionId | null => SECTIONS.find((s) => s.id === new URLSearchParams(window.location.search).get('section'))?.id ?? null;

interface SettingsProps extends MenuChoices {
  currentUser?: any;
  onOpenEditProfile?: () => void;
}

export default function Settings({ currentUser, onOpenEditProfile, ...menus }: SettingsProps) {
  const [chosen, setChosen] = useState<SectionId | null>(sectionInAddress);
  const page = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const cameFromList = useRef(false);
  // Phones show the list first. Wider screens show both, so something is always open.
  const section = SECTIONS.find((s) => s.id === chosen) ?? SECTIONS[0];

  useEffect(() => {
    const onBack = () => {
      cameFromList.current = false;
      if (window.location.pathname === '/settings') setChosen(sectionInAddress());
    };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, []);

  const open = (id: SectionId) => {
    const go = chosen ? replaceRoute : pushRoute;
    if (!chosen) cameFromList.current = true;
    go({ tab: 'settings' }, `?section=${id}`);
    setChosen(id);
    requestAnimationFrame(() => {
      page.current?.scrollIntoView({ block: 'start' });
      title.current?.focus({ preventScroll: true });
    });
  };

  const backToList = () => {
    if (cameFromList.current) {
      window.history.back();
    } else {
      replaceRoute({ tab: 'settings' });
      setChosen(null);
    }
  };

  return (
    <div ref={page} className={`settings-page ${chosen ? 'settings-open' : ''}`}>
      <h1 className="settings-title">Settings</h1>
      <div className="settings-columns">
        <nav className="settings-nav" aria-label="Settings">
          {SECTIONS.map(({ id, label, text, icon: Icon }) => (
            <button key={id} type="button" aria-current={section.id === id ? 'page' : undefined} onClick={() => open(id)}>
              <Icon size={20} aria-hidden="true" />
              <span>
                <strong>{label}</strong>
                <small>{text}</small>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          ))}
        </nav>
        <div className="settings-content">
          <header>
            <button type="button" className="settings-back" onClick={backToList} aria-label="Back to all settings">
              <ArrowLeft size={20} aria-hidden="true" />
            </button>
            <h2 ref={title} tabIndex={-1}>{section.label}</h2>
          </header>
          {section.id === 'account' && <AccountSection user={currentUser} onEditProfile={onOpenEditProfile} />}
          {section.id === 'privacy' && <PrivacySection user={currentUser} />}
          {section.id === 'notifications' && <NotificationsSection userId={currentUser?.id} />}
          {section.id === 'appearance' && <AppearanceSection {...menus} />}
          {section.id === 'help' && <HelpSection />}
          {section.id === 'legal' && <LegalSection />}
        </div>
      </div>
    </div>
  );
}
