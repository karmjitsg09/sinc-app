import React from 'react';
import { ChevronRight } from 'lucide-react';

/** A titled block of rows. */
export function SettingsGroup({ title, text, children }: { title: string; text?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="settings-group">
      <h3>{title}</h3>
      {text && <p className="settings-group-text">{text}</p>}
      <div className="settings-rows">{children}</div>
    </section>
  );
}

/** A name and explanation, with whatever belongs to it on the right. */
export function SettingsRow({ label, text, children, className = '' }: { label: React.ReactNode; text?: React.ReactNode; children?: React.ReactNode; className?: string }) {
  return (
    <div className={`settings-row ${className}`}>
      <div className="settings-row-words">
        <div className="settings-row-label">{label}</div>
        {text && <div className="settings-row-text">{text}</div>}
      </div>
      {children}
    </div>
  );
}

interface SwitchRowProps {
  label: string;
  text?: string;
  on: boolean;
  onToggle: () => void;
  disabled?: boolean;
  id?: string;
  className?: string;
}

export function SwitchRow({ label, text, on, onToggle, disabled, id, className }: SwitchRowProps) {
  return (
    <SettingsRow label={label} text={text} className={className}>
      <button type="button" id={id} role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`toggle-switch ${on ? 'active' : ''}`} onClick={onToggle}>
        <span className="toggle-slider" />
      </button>
    </SettingsRow>
  );
}

/** A row that leads to another page. */
export function LinkRow({ label, text, href }: { label: string; text?: string; href: string }) {
  return (
    <a className="settings-row settings-row-link" href={href}>
      <span className="settings-row-words">
        <span className="settings-row-label">{label}</span>
        {text && <span className="settings-row-text">{text}</span>}
      </span>
      <ChevronRight size={18} aria-hidden="true" />
    </a>
  );
}
