'use client';

import React from 'react';
import { useStorageChoice } from '@/lib/storageConsent';
import StorageAnswer, { useSaveStorageChoice } from './StorageAnswer';

/** The cookie and storage choice. Shown on its own page and in Settings. */
export default function StoragePreferences() {
  const choice = useStorageChoice();
  const save = useSaveStorageChoice();
  const allowed = choice === 'all';
  return (
    <div className="storage-choices">
      <div className="storage-choice">
        <div>
          <strong id="storage-necessary">Necessary</strong>
          <p>Keeps you logged in, protects the service against attacks, and remembers your theme, menu layout and this choice. SINC does not work without it.</p>
        </div>
        <span className="storage-always">Always on</span>
      </div>
      <div className="storage-choice">
        <div>
          <strong>Faster pages</strong>
          <p>Keeps a copy of your own profile details and the shapes of pictures in this browser, so pages open faster. Turning it off deletes these copies.</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={allowed}
          aria-label="Faster pages"
          className={`toggle-switch ${allowed ? 'active' : ''}`}
          onClick={() => save(allowed ? 'necessary' : 'all')}
        >
          <span className="toggle-slider" />
        </button>
      </div>
      {choice === null && (
        <>
          <p className="storage-none">You have not chosen yet, so only what is necessary is kept.</p>
          <StorageAnswer />
        </>
      )}
      <p className="storage-none">SINC uses no advertising or analytics cookies, so there is nothing to switch off for those.</p>
    </div>
  );
}
