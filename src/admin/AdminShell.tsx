'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Flag, Gauge, History, LogOut, MessageSquareOff, Monitor, Moon, Search, Sun, UsersRound, type LucideIcon } from 'lucide-react';
import BrandLogo from '@/components/brand/BrandLogo';
import { useTheme } from '@/context/ThemeContext';
import { onReconnect } from '@/lib/onReconnect';
import { supabase } from '@/lib/supabase';
import { adminCall, adminKey } from './api';
import { useAdmin } from './context';
import type { ReportList, VerificationNews } from './types';
import { Person } from './ui';
import { ROLE_NAME } from './words';

const SECTIONS: { href: string; label: string; short?: string; icon: LucideIcon; needs: string }[] = [
  { href: '/admin', label: 'Overview', short: 'Home', icon: Gauge, needs: 'view_dashboard' },
  { href: '/admin/reports', label: 'Reports', icon: Flag, needs: 'view_passed_reports' },
  { href: '/admin/verification', label: 'Verification', short: 'Badges', icon: BadgeCheck, needs: 'view_verification' },
  { href: '/admin/members', label: 'Members', icon: Search, needs: 'search_members' },
  { href: '/admin/words', label: 'Blocked words', short: 'Words', icon: MessageSquareOff, needs: 'manage_words' },
  { href: '/admin/team', label: 'Team', icon: UsersRound, needs: 'view_team' },
  { href: '/admin/activity', label: 'Activity log', short: 'Activity', icon: History, needs: 'view_log' },
];

// One button goes round the three choices.
const THEMES = {
  default: { name: 'Default', icon: Monitor, next: 'light' },
  light: { name: 'Light', icon: Sun, next: 'dark' },
  dark: { name: 'Dark', icon: Moon, next: 'default' },
} as const;

/** Lists and numbers that change through others. */
const LIVE = ['report-counts', 'reports', 'passed', 'verification-news', 'verification-figures', 'verification-requests', 'verification-request', 'open-operations', 'dashboard'];

/**
 * Reads the lists on screen again when the database says that the team's work changed. It never says what changed.
 * The lists also refresh every minute, so a page that cannot listen is late and not wrong.
 */
function useAdminNews() {
  const queryClient = useQueryClient();
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        void queryClient.invalidateQueries({ queryKey: adminKey(), predicate: (q) => LIVE.includes(String(q.queryKey[1])) });
      }, 500);
    };
    const channel = supabase.channel('admin-news', { config: { private: true } }).on('broadcast', { event: 'changed' }, refresh);
    // The connection needs the token from after the authenticator code.
    void supabase.realtime.setAuth().then(() => {
      if (!stopped) channel.subscribe(onReconnect(refresh));
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [queryClient]);
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { me, can, signOut } = useAdmin();
  useAdminNews();
  const { theme, setTheme } = useTheme();
  const { name: themeName, icon: ThemeIcon, next: nextTheme } = THEMES[theme];
  const themeLabel = `Theme: ${themeName}. Change to ${THEMES[nextTheme].name}`;
  const pathname = usePathname();
  const [leaving, setLeaving] = useState(false);
  const counts = useQuery({
    queryKey: adminKey('report-counts'),
    queryFn: async () => (await adminCall<ReportList>('reports', { p_tab: me.role === 'owner' ? 'owner' : 'waiting' })).counts,
    enabled: can('view_reports'),
    refetchInterval: 60_000,
  }).data;
  const waiting = counts ? counts.waiting + (me.role === 'owner' ? counts.owner : 0) : 0;
  const news = useQuery({ queryKey: adminKey('verification-news'), queryFn: () => adminCall<VerificationNews>('verification-news', { p_seen: false }), enabled: can('view_verification'), refetchInterval: 60_000 }).data;
  const sections = SECTIONS.filter((s) => can(s.needs));
  const isCurrent = (href: string) => (href === '/admin' ? pathname === href : pathname.startsWith(href));

  return (
    <div className="adm">
      <div className="adm-side">
        <Link href="/admin" className="adm-brand" aria-label="SINC admin, first page">
          <BrandLogo size="sm" variant="lockup" alt="" />
          <span>Admin</span>
        </Link>
        <nav className="adm-nav" aria-label="Sections">
          {sections.map(({ href, label, short, icon: Icon }) => (
            <Link key={href} href={href} aria-current={isCurrent(href) ? 'page' : undefined}>
              <Icon size={20} aria-hidden />
              <span className="adm-nav-long">{label}</span>
              <span className="adm-nav-short" aria-hidden>{short ?? label}</span>
              {href === '/admin/verification' && Boolean(news?.unread) && <span className="adm-count">{news!.unread}<span className="sinc-visually-hidden"> new</span></span>}
              {href === '/admin/reports' && waiting > 0 && <span className={`adm-count${counts?.late ? ' is-late' : ''}`}>{waiting > 99 ? '99+' : waiting}<span className="sinc-visually-hidden"> waiting</span></span>}
            </Link>
          ))}
        </nav>
        <div className="adm-me">
          <Person username={me.username} name={ROLE_NAME[me.role]} avatarUrl={me.avatar_url} />
          <button type="button" className="sinc-icon-btn" aria-label={themeLabel} title={themeLabel} onClick={() => setTheme(nextTheme)}>
            <ThemeIcon size={18} />
          </button>
          <button type="button" className="sinc-icon-btn" aria-label="Log out" disabled={leaving} onClick={() => { setLeaving(true); void signOut(); }}>
            <LogOut size={18} />
          </button>
        </div>
      </div>
      <main id="sinc-main-content" className="adm-main" tabIndex={-1}>
        <div key={pathname} className="adm-page">{children}</div>
      </main>
    </div>
  );
}
