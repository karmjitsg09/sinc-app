/**
 * For `channel.subscribe(...)`. Changes made while the live connection was lost are never received, so `catchUp`
 * runs each time it is back. It does not run the first time: the page has just read everything then.
 */
export function onReconnect(catchUp: () => void): (status: string) => void {
  let connectedBefore = false;
  return (status) => {
    if (status !== 'SUBSCRIBED') return;
    if (connectedBefore) catchUp();
    connectedBefore = true;
  };
}
