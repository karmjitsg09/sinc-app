import React from 'react';
import { ThemePicker } from '../ThemePicker';
import { SettingsGroup, SwitchRow } from './SettingsParts';

export interface MenuChoices {
  showBottomNav: boolean;
  onToggleBottomNav: () => void;
  showVerticalRail: boolean;
  onToggleVerticalRail: () => void;
  isLeftSidebarOpen: boolean;
  onToggleLeftSidebar: () => void;
}

export default function AppearanceSection(menus: MenuChoices) {
  return (
    <>
      <section className="settings-group">
        <ThemePicker />
        <p className="settings-group-text">Saved to your account, so the SINC mobile app uses it too.</p>
      </section>
      <SettingsGroup title="Menus" text="Saved in this browser.">
        <SwitchRow className="settings-wide-only" label="Side menu with names" text="The full menu on the left" on={menus.isLeftSidebarOpen} onToggle={menus.onToggleLeftSidebar} />
        <SwitchRow className="settings-wide-only" label="Shortcut icons" text="The narrow column of topics and domains" on={menus.showVerticalRail} onToggle={menus.onToggleVerticalRail} />
        <SwitchRow label="Bottom bar" text="Home, Domains, Messages, Search and Profile. Shown while the side menu is closed." on={menus.showBottomNav} onToggle={menus.onToggleBottomNav} />
      </SettingsGroup>
    </>
  );
}
