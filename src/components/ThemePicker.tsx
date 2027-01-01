'use client';

import type { AppearancePreference } from '@sinc/shared';
import { useTheme } from '@/context/ThemeContext';
import type { EffectiveTheme } from '@/lib/theme';

const CHOICES: { value: AppearancePreference; name: string; text: string; shows: EffectiveTheme[] }[] = [
  { value: 'dark', name: 'Dark Black', text: 'Deep black appearance for a modern experience.', shows: ['dark'] },
  { value: 'system', name: 'System Default', text: 'Automatically follows your device appearance.', shows: ['light', 'dark'] },
];

/** A small drawing of the app. Its colours are the real ones: data-theme switches the tokens inside it. */
const Preview = ({ shows }: { shows: EffectiveTheme[] }) => (
  <span className="theme-preview" aria-hidden="true">
    {shows.map((theme) => (
      <span key={theme} data-theme={theme}>
        <i className="theme-preview-bar"><b /></i>
        <i className="theme-preview-side"><b /><b /><b /></i>
        <i className="theme-preview-card"><b /><b /><b /></i>
        <i className="theme-preview-card"><b /><b /></i>
      </span>
    ))}
  </span>
);

export function ThemePicker() {
  const { theme, effectiveTheme, setTheme } = useTheme();
  return (
    <fieldset className="theme-picker">
      <legend>Theme</legend>
      {CHOICES.map(({ value, name, text, shows }) => (
        <label key={value} className="theme-choice">
          <Preview shows={shows} />
          <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => setTheme(value)} aria-describedby={`theme-${value}-text`} />
          <span className="theme-choice-name">{name}</span>
          <span className="theme-choice-text" id={`theme-${value}-text`}>
            {text}
            {value === 'system' && theme === 'system' && ` Your device is using ${effectiveTheme} mode now.`}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
