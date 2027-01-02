import React, { lazy, useState, type ComponentType } from 'react';

/**
 * A screen whose code loads when it is needed. `preload` fetches it ahead of time, and a screen that is already
 * there shows at once instead of behind "Loading...".
 */
export function lazyView<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let ready: ComponentType<P> | null = null;
  const fetchView = () => load().then((m) => {
    ready = m.default;
    return m;
  });
  const Lazy = lazy(fetchView) as unknown as ComponentType<P>;
  // The choice is kept for as long as the screen is open: changing it would start the screen over.
  const View = (props: P) => {
    const [Screen] = useState<ComponentType<P>>(() => ready ?? Lazy);
    return <Screen {...props} />;
  };
  // Nobody waits for a preload, so a failed one is left to the real request, which shows the error.
  const preload = () => void fetchView().catch(() => undefined);
  return Object.assign(View, { preload });
}
