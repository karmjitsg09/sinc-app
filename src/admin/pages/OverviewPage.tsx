'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { DOMAINS } from '@sinc/shared';
import { adminCall, adminKey } from '../api';
import { useAdminTitle } from '../Authenticator';
import { Bars, Columns, type Unit } from '../charts';
import { useAdmin } from '../context';
import type { Compared, Dashboard, OpenOperation } from '../types';
import { ActionDialog, LoadError, Loading, PageHead } from '../ui';
import { age, formatDateTime, hoursSince, TYPE_NAME, WORK_NAME } from '../words';
import { NoAccess } from './NoAccess';
import { VerificationSummary } from './VerificationSummary';

/** Every waiting report on one line from "just now" to the 24 hours in which SINC answers, and beyond. */
function DayLine({ reports }: { reports: NonNullable<Dashboard['reports']> }) {
  const hours = Array.from({ length: 24 }, () => 0);
  for (const r of reports.line) {
    const h = Math.floor(hoursSince(r.at));
    if (h < 24) hours[Math.max(0, h)] += 1;
  }
  const most = Math.max(4, ...hours);
  const oldest = reports.line[0];
  return (
    <section className={`adm-day${reports.late ? ' is-late' : ''}`} aria-labelledby="adm-day-title">
      <div className="adm-day-head">
        <div>
          <h2 id="adm-day-title">{reports.waiting === 0 ? 'No reports are waiting' : `${reports.waiting} ${reports.waiting === 1 ? 'report is' : 'reports are'} waiting`}</h2>
          <p>{oldest ? `${reports.late ? `${reports.late} waited more than 24 hours. ` : ''}The oldest is a ${TYPE_NAME[oldest.target_type].toLowerCase()} reported ${age(oldest.at)} ago.` : 'New reports from members appear here.'}</p>
        </div>
        {oldest && <Link className="sinc-btn sinc-btn-primary" href={`/admin/reports?tab=waiting&item=${oldest.target_type}.${oldest.target_id}`}>Open the oldest</Link>}
      </div>
      <div className="adm-day-line" aria-hidden>
        <div className="adm-day-hours">
          {hours.map((n, h) => <span key={h} style={{ height: n ? `${Math.max(12, (n / most) * 100)}%` : 0 }} />)}
        </div>
        <div className="adm-day-late"><strong>{reports.late}</strong></div>
        <span>just now</span><span>12 h</span><span>24 h</span><span>late</span>
      </div>
      {reports.owner > 0 && <Link className="adm-day-owner" href="/admin/reports?tab=owner">{reports.owner} {reports.owner === 1 ? 'is' : 'are'} waiting for an owner</Link>}
    </section>
  );
}

function Unfinished() {
  const queryClient = useQueryClient();
  const [again, setAgain] = useState<OpenOperation | null>(null);
  const work = useQuery({ queryKey: adminKey('open-operations'), queryFn: () => adminCall<OpenOperation[]>('open-operations', {}), refetchInterval: 60_000 });
  if (work.isError) return <LoadError error={work.error} onRetry={() => work.refetch()} />;
  if (!work.data?.length) return null;
  return (
    <section>
      <h2>Not finished</h2>
      <p className="adm-note">These decisions are saved, but a last step did not work. Run it again; nothing happens twice.</p>
      <ul className="adm-list">
        {work.data.map((w) => (
          <li key={w.id} className="adm-row adm-spread">
            <div>
              <strong>{WORK_NAME[w.kind]}{w.target_username ? `, @${w.target_username}` : ''}</strong>
              <p className="adm-small">{formatDateTime(w.created_at)}, tried {w.attempts === 1 ? 'once' : `${w.attempts} times`}{w.reason ? `. ${w.reason}` : ''}</p>
            </div>
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => setAgain(w)}>Run again</button>
          </li>
        ))}
      </ul>
      <ActionDialog open={again !== null} onClose={() => setAgain(null)} title="Run this step again" description={again ? `${WORK_NAME[again.kind]}${again.target_username ? `, @${again.target_username}` : ''}` : ''}
        confirm="Run again" call="run-operation" input={() => ({ p_id: again!.id })} success="Finished"
        onDone={() => void queryClient.invalidateQueries({ queryKey: adminKey(), predicate: (q) => q.queryKey[1] !== 'session' })} />
    </section>
  );
}

function difference(now: number, before: number, name: string): string {
  if (now === before) return `same as ${name}`;
  return `${Math.abs(now - before).toLocaleString()} ${now > before ? 'more' : 'fewer'} than ${name}`;
}

/** A total, and how it grew today, this week and this month. */
function Growth({ title, total, added }: { title: string; total: number; added: Compared }) {
  const periods: [string, number, string][] = [
    ['Today', added.today, difference(added.today, added.yesterday, 'yesterday')],
    ['Last 7 days', added.week, difference(added.week, added.week_before, 'the 7 days before')],
    ['Last 30 days', added.month, difference(added.month, added.month_before, 'the 30 days before')],
  ];
  return (
    <section className="adm-growth">
      <h2>{title}</h2>
      <p className="adm-total"><strong>{total.toLocaleString()}</strong> in total</p>
      <dl>
        {periods.map(([name, n, text]) => <div key={name}><dt>{name}</dt><dd>{n > 0 && '+'}{n.toLocaleString()}</dd><dd className="adm-small">{text}</dd></div>)}
      </dl>
    </section>
  );
}

const UNITS: [Unit, string, string][] = [['day', 'Daily', 'per day, last 30 days'], ['week', 'Weekly', 'per week, last 12 weeks'], ['month', 'Monthly', 'per month, last 12 months']];

export function OverviewPage() {
  const { can } = useAdmin();
  const [unit, setUnit] = useState<Unit>('day');
  useAdminTitle('Overview');
  const overview = useQuery({
    queryKey: adminKey('dashboard'),
    queryFn: () => adminCall<Dashboard>('dashboard', { p_zone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    enabled: can('view_dashboard'), staleTime: 60_000, refetchInterval: 60_000,
  });
  if (!can('view_dashboard')) {
    if (can('view_verification')) redirect('/admin/verification'); // the first page of the verification team
    return <NoAccess />;
  }
  if (overview.isPending) return <><PageHead title="Overview" /><Loading rows={5} label="Loading the overview" /></>;
  // Figures that were loaded stay on the page when a later refresh fails; the line under the title says how old they are.
  if (!overview.data) return <><PageHead title="Overview" /><LoadError error={overview.error} onRetry={() => overview.refetch()} /></>;
  const d = overview.data;
  const per = UNITS.find(([u]) => u === unit)![2];
  const steps = d.over_time[unit];
  const activity: [string, number][] = [
    ['Members seen today', d.seen.today], ['Seen in 7 days', d.seen.week], ['Seen in 30 days', d.seen.month], ['Comments', d.totals.comments],
    ['Likes', d.totals.likes], ['Messages', d.totals.messages], ['Updates live now', d.totals.stories], ['Suspended now', d.suspended],
  ];
  return (
    <div className="adm-overview">
      <PageHead title="Overview" intro={`${overview.isError ? 'Could not refresh. ' : ''}Figures from ${formatDateTime(new Date(overview.dataUpdatedAt).toISOString())}.`}>
        <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => void overview.refetch()} disabled={overview.isFetching}><RefreshCw size={16} aria-hidden /> Refresh</button>
      </PageHead>
      {d.reports && <DayLine reports={d.reports} />}
      <Unfinished />
      <div className="adm-pair">
        <Growth title="Members" total={d.totals.members} added={d.joined} />
        <Growth title="Posts" total={d.totals.posts} added={d.posted} />
      </div>
      <section aria-label="Over time">
        <div className="adm-spread adm-over-time">
          <h2>Over time</h2>
          <div className="adm-choice" role="group" aria-label="Show new members and posts">
            {UNITS.map(([u, name]) => <button key={u} type="button" aria-pressed={u === unit} onClick={() => setUnit(u)}>{name}</button>)}
          </div>
        </div>
        <div className="adm-pair">
          <Columns key={`members-${unit}`} title={`New members ${per}`} unit={unit} one="new member" many="new members" steps={steps.map((s) => ({ from: s.from, n: s.members }))} />
          <Columns key={`posts-${unit}`} title={`Posts ${per}`} unit={unit} one="post" many="posts" steps={steps.map((s) => ({ from: s.from, n: s.posts }))} />
        </div>
      </section>
      {can('view_verification') && <VerificationSummary unit={unit} per={per} />}
      <section>
        <h2>Activity</h2>
        <dl className="adm-week">
          {activity.map(([name, n]) => <div key={name}><dt>{name}</dt><dd>{n.toLocaleString()}</dd></div>)}
        </dl>
      </section>
      <section>
        <h2>Posts by hub, last 30 days</h2>
        {d.hubs.length === 0 ? <p className="adm-small">Nobody posted in the last 30 days.</p>
          : <Bars rows={d.hubs.map((h) => ({ id: h.id, name: DOMAINS.find((x) => x.id === h.id)?.name ?? h.id.replaceAll('_', ' '), n: h.posts }))} />}
      </section>
      <p><Link className="sinc-btn sinc-btn-secondary" href="/admin/members">Find a member</Link></p>
    </div>
  );
}
