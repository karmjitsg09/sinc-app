'use client';

import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useModKey } from '../lib/shortcuts';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastExtras {
  id?: string;
  /** A button in the message, such as Undo. Ctrl/⌘+Z does the same. */
  action?: { label: string; onSelect: () => void };
  /** The message is gone without its button having been used: its time was up, or it was closed. */
  onGone?: () => void;
}

export interface ToastMessage extends ToastExtras {
  id: string;
  type: ToastType;
  message: string;
  duration?: number;
}

interface ToastContextValue {
  show: (message: string, type?: ToastType, duration?: number, extras?: ToastExtras) => void;
  success: (message: string, duration?: number) => void;
  error: (message: string, duration?: number) => void;
  info: (message: string, duration?: number) => void;
  warning: (message: string, duration?: number) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

// Global event bus for non-React contexts
const TOAST_EVENT = 'sinc:toast-event';
const DISMISS_EVENT = 'sinc:toast-dismiss';

export const dismissToast = (id: string) => window.dispatchEvent(new CustomEvent(DISMISS_EVENT, { detail: id }));

export function showToast(message: string, type: ToastType = 'info', duration: number = 4000, extras?: ToastExtras) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(TOAST_EVENT, {
        detail: { message, type, duration, extras }
      })
    );
  }
}

export function showToastError(message: string, duration: number = 4500) {
  showToast(message, 'error', duration);
}

export function showToastSuccess(message: string, duration: number = 3500) {
  showToast(message, 'success', duration);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const show = useCallback(
    (message: string, type: ToastType = 'info', duration: number = 4000, extras?: ToastExtras) => {
      if (!message) return;
      const newToast: ToastMessage = { id: `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`, type, message, duration, ...extras };

      // At most 3 at a time, but one with a button stays until its time is up.
      setToasts((prev) => {
        const dropped = prev.length > 2 ? prev.find((t) => !t.action) : undefined;
        return [...prev.filter((t) => t !== dropped), newToast];
      });
    },
    []
  );

  const success = useCallback((msg: string, dur?: number) => show(msg, 'success', dur || 3500), [show]);
  const error = useCallback((msg: string, dur?: number) => show(msg, 'error', dur || 4500), [show]);
  const info = useCallback((msg: string, dur?: number) => show(msg, 'info', dur || 3500), [show]);
  const warning = useCallback((msg: string, dur?: number) => show(msg, 'warning', dur || 4000), [show]);

  // Listen for global custom events
  useEffect(() => {
    const handleCustomToast = (event: Event) => {
      const customEvent = event as CustomEvent<{ message: string; type: ToastType; duration?: number; extras?: ToastExtras }>;
      if (customEvent.detail) {
        show(customEvent.detail.message, customEvent.detail.type || 'info', customEvent.detail.duration, customEvent.detail.extras);
      }
    };

    const handleDismiss = (event: Event) => dismiss((event as CustomEvent<string>).detail);

    window.addEventListener(TOAST_EVENT, handleCustomToast);
    window.addEventListener(DISMISS_EVENT, handleDismiss);
    return () => {
      window.removeEventListener(TOAST_EVENT, handleCustomToast);
      window.removeEventListener(DISMISS_EVENT, handleDismiss);
    };
  }, [show, dismiss]);

  const undoable = toasts.findLast((t) => t.action);
  useEffect(() => {
    if (!undoable) return;
    const onKey = (e: KeyboardEvent) => {
      // While writing, the key takes back what was typed.
      if (e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || e.shiftKey || (e.target as HTMLElement).closest?.('input, textarea, [contenteditable="true"]')) return;
      e.preventDefault();
      dismiss(undoable.id);
      undoable.action!.onSelect();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoable, dismiss]);

  const value = useMemo(() => ({ show, success, error, info, warning, dismiss }), [show, success, error, info, warning, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Toast Overlay Container */}
      <div
        role="status"
        aria-atomic="false"
        style={{
          position: 'fixed',
          top: 'max(20px, calc(env(safe-area-inset-top, 0px) + 8px))',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 99999,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '8px',
          pointerEvents: 'none',
          width: '100%',
          maxWidth: '460px',
          padding: '0 16px'
        }}
      >
        {toasts.map((t) => <Toast key={t.id} toast={t} onDismiss={dismiss} />)}
      </div>
    </ToastContext.Provider>
  );
}

function Toast({ toast: t, onDismiss }: { toast: ToastMessage; onDismiss: (id: string) => void }) {
  const mod = useModKey();
  // It waits while it is pointed at or has the focus.
  const [held, setHeld] = useState(false);
  const close = () => {
    onDismiss(t.id);
    t.onGone?.();
  };
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (held || !t.duration || t.duration <= 0) return;
    const timer = setTimeout(() => latest.current(), t.duration);
    return () => clearTimeout(timer);
  }, [held, t.duration]);

  const isError = t.type === 'error';
  const isSuccess = t.type === 'success';
  const isWarning = t.type === 'warning';

  const tone = isError ? 'var(--sinc-danger)' : isSuccess ? 'var(--sinc-success)' : isWarning ? 'var(--sinc-warning)' : 'var(--text-link)';

  const icon = isError ? '✕' : isSuccess ? '✓' : isWarning ? '⚠' : 'ℹ';

  return (
    <div
      role={isError ? 'alert' : undefined}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      style={{
        pointerEvents: 'auto',
        width: '100%',
        backgroundColor: 'var(--sinc-bg-elevated)',
        border: `1.5px solid ${tone}`,
        borderRadius: '12px',
        padding: '10px 14px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        boxShadow: 'var(--sinc-shadow-lg)',
        color: 'var(--sinc-text-primary)',
        fontSize: '13px',
        fontWeight: 600,
        animation: 'sincToastSlideDown 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
        transition: 'all 0.2s ease'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
        <div
          style={{
            width: '22px',
            height: '22px',
            borderRadius: '50%',
            border: `1px solid color-mix(in srgb, ${tone} 40%, transparent)`,
            color: tone,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '12px',
            fontWeight: 800,
            flexShrink: 0
          }}
        >
          {icon}
        </div>
        <span
          style={{
            overflowWrap: 'break-word',
            wordBreak: 'break-word',
            lineHeight: '1.4'
          }}
        >
          {t.message}
        </span>
      </div>
      {t.action && (
        <button
          type="button"
          className="toast-action"
          title={`${t.action.label} (${mod === '⌘' ? '⌘Z' : 'Ctrl+Z'})`}
          onClick={() => {
            onDismiss(t.id);
            t.action!.onSelect();
          }}
        >
          {t.action.label}
        </button>
      )}
      <button
        type="button"
        className="toast-close"
        onClick={close}
        aria-label="Close notification"
        style={{
          background: 'none',
          border: 'none',
          color: 'var(--sinc-text-muted)',
          cursor: 'pointer',
          fontSize: '15px',
          padding: '2px 6px',
          borderRadius: '4px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0
        }}
      >
        ✕
      </button>
    </div>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    // Fallback if rendered outside provider
    return {
      show: (msg: string, type: ToastType = 'info', dur?: number, extras?: ToastExtras) => showToast(msg, type, dur, extras),
      success: (msg: string, dur?: number) => showToastSuccess(msg, dur),
      error: (msg: string, dur?: number) => showToastError(msg, dur),
      info: (msg: string, dur?: number) => showToast(msg, 'info', dur),
      warning: (msg: string, dur?: number) => showToast(msg, 'warning', dur),
      dismiss: () => {}
    };
  }
  return ctx;
}
