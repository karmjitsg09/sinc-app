import React from 'react';

const Line = ({ width, height }: { width: number | string; height?: number }) => <span className="sinc-skeleton" style={{ width, height }} />;

/** A screen whose code is still on its way: a heading and a block, where nearly every screen has them. */
export function ScreenLoading() {
  return (
    <div className="screen-loading" role="status" aria-label="Loading">
      <Line width="34%" height={22} />
      <span className="sinc-skeleton screen-loading-block" />
    </div>
  );
}

/** A profile, in the boxes of the real one (ProfileHeader), so nothing moves when it arrives. */
export function ProfileLoading() {
  return (
    <div className="main-content profile-page-content">
      <div className="content-card profile-content-card" role="status" aria-label="Loading profile">
        <div className="profile-pinned-header-container">
          <div className="profile-header-card-v2">
            <div className="profile-cover-banner"><span className="sinc-skeleton skeleton-fill" /></div>
            <div className="profile-body-wrapper">
              <div className="profile-avatar-row">
                <div className="profile-main-avatar skeleton-avatar"><span className="sinc-skeleton skeleton-fill" /></div>
              </div>
              <div className="profile-identity-block skeleton-stack">
                <Line width="42%" height={22} />
                <Line width="26%" />
                <Line width="64%" />
              </div>
              <div className="profile-stats-strip">
                {[0, 1, 2].map((i) => <Line key={i} width={72} height={18} />)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Rows of the notifications page. */
export function NotificationsLoading() {
  return (
    <div className="notifications-stream-list" role="status" aria-label="Loading notifications">
      {[52, 38, 60, 44].map((w) => (
        <div key={w} className="notification-item-row is-loading">
          <div className="notif-avatar-col"><span className="sinc-skeleton notif-avatar" /></div>
          <div className="notif-center-col skeleton-stack"><Line width="32%" /><Line width={`${w}%`} /></div>
        </div>
      ))}
    </div>
  );
}

/** Cards with a title and a few lines: projects, experience, education, certificates, awards and their updates. */
export function EntryCardsLoading({ label }: { label: string }) {
  return (
    <div className="entry-cards-loading" role="status" aria-label={label}>
      {[46, 58].map((w) => <div key={w} className="skeleton-stack"><Line width={`${w}%`} height={16} /><Line width="30%" /><Line width="86%" /></div>)}
    </div>
  );
}
