import React from 'react';
import { useToast } from '@/context/ToastContext';
import { setStorageChoice, type StorageChoice } from '@/lib/storageConsent';

/** Saves the choice, and says so when this browser refused to. */
export function useSaveStorageChoice() {
  const toast = useToast();
  return (choice: StorageChoice) => {
    try {
      setStorageChoice(choice);
      toast.success('Your choice is saved in this browser');
    } catch {
      toast.error('Your choice could not be saved, because this browser does not let websites store anything right now.');
    }
  };
}

/** The two answers, side by side and equally easy to choose. */
export default function StorageAnswer() {
  const save = useSaveStorageChoice();
  return (
    <div className="storage-answer">
      <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => save('necessary')}>Only necessary</button>
      <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => save('all')}>Allow</button>
    </div>
  );
}
