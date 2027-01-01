/** True while a member stays within so many calls a minute. Every server instance counts for itself, which is enough to stop a loop. */
export function perMinute(limit: number): (userId: string) => boolean {
  const asked = new Map<string, number>();
  let minute = 0;
  return (userId) => {
    const now = Math.floor(Date.now() / 60_000);
    if (now !== minute) {
      minute = now;
      asked.clear();
    }
    const count = (asked.get(userId) ?? 0) + 1;
    asked.set(userId, count);
    return count <= limit;
  };
}
