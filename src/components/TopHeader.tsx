import React, { useState, useEffect } from 'react';
import { Clapperboard, Search, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import Link from 'next/link';
import BrandLogo from './brand/BrandLogo';

export interface TopHeaderProps {
  onSelectTab?: (tabId: string) => void;
  onSearch?: (query: string) => void;
  onSearchSubmit?: (query: string) => void;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
  onOpenCreatePost?: () => void;
  showSearchIcon?: boolean;
  onSearchClick?: () => void;
  /** Opens the global command palette (⌘K). */
  onOpenCommandPalette?: () => void;
}

export default function TopHeader({
  onSelectTab = () => {},
  onToggleSidebar = () => {},
  isSidebarOpen = false,
  onOpenCommandPalette
}: TopHeaderProps) {
  const [isMac, setIsMac] = useState(false);
  useEffect(() => {
    setIsMac(typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
  }, []);

  return (
    <header className="top-header" role="banner">
      {/* Left branding & visible sidebar collapse/expand toggle */}
      <div className="top-header-left">
        <button
          type="button"
          className="sidebar-toggle-btn mobile-sidebar-toggle"
          onClick={onToggleSidebar}
          aria-label={isSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          title={isSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
        >
          {isSidebarOpen ? <PanelLeftClose size={19} /> : <PanelLeftOpen size={19} />}
        </button>

        <Link
          href="/"
          className="brand-logo-container"
          onClick={(e) => { e.preventDefault(); onSelectTab('home'); }}
          aria-label="SINC home"
        >
          <BrandLogo variant="lockup" size={34} className="topheader-logo" />
        </Link>
      </div>

      {/* Center: global search opens the command palette */}
      <div className="top-header-center">
        <button
          type="button"
          className="global-search-trigger"
          onClick={() => (onOpenCommandPalette ? onOpenCommandPalette() : onSelectTab('search'))}
          aria-label="Search SINC"
          aria-keyshortcuts="Control+K Meta+K"
        >
          <Search size={16} className="global-search-icon" aria-hidden="true" />
          <span className="global-search-placeholder">Search people, domains, or jump to…</span>
          <kbd className="global-search-shortcut">{isMac ? '⌘' : 'Ctrl'} K</kbd>
        </button>
      </div>

      {/* Right: videos and search on small screens. Notifications, profile and sign out are in the side menu. */}
      <div className="top-header-right">
        <button type="button" className="header-action-btn header-search-mobile" onClick={() => onSelectTab('reels')} aria-label="Reels"><Clapperboard size={18} aria-hidden="true" /></button>
        <button
          type="button"
          className="header-action-btn header-search-mobile"
          onClick={() => (onOpenCommandPalette ? onOpenCommandPalette() : onSelectTab('search'))}
          aria-label="Search SINC"
        >
          <Search size={18} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
