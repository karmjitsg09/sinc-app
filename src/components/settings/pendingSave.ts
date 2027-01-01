/** Saves still on their way. A section that is closed and opened again waits for them, so it never starts from old values. */
let pending: Promise<unknown> = Promise.resolve();

export function trackSave<T>(save: Promise<T>): Promise<T> {
  pending = Promise.allSettled([pending, save]);
  return save;
}
export const savesDone = () => pending;
