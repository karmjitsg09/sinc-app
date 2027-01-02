import { BRAND, designTokens } from '@sinc/shared';

/**
 * Where the link in the confirmation email of the phone app ends: it opens the app again.
 * The email cannot link to the app itself, because it may be read on a computer or a phone without the app.
 *
 * A plain page on purpose. The link also carries a login, which the website's own pages would use to sign
 * this browser in. Here it is only removed from the address: the app logs the member in by itself.
 */
export const dynamic = 'force-static';

/** Handled in apps/mobile/src/app/+native-intent.ts. */
const APP_LINK = 'sinc://confirmed';

const { light, dark } = designTokens.colors;
const colors = (c: typeof light) =>
  `--bg:${c.bgApp};--text:${c.textPrimary};--quiet:${c.textSecondary};--brand:${c.brand};--line:${c.border}`;

const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>Confirm your email · ${BRAND.name}</title>
<link rel="icon" href="${BRAND.web.favicon32}">
<style>
:root{${colors(light)}}
@media (prefers-color-scheme:dark){:root{${colors(dark)}}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:center}
main{width:100%;max-width:360px}
h1{margin:20px 0 8px;font-size:24px;line-height:1.25}
p{margin:0 0 24px;color:var(--quiet)}
a{display:block;margin-top:12px;padding:12px 16px;border:1px solid var(--line);border-radius:12px;color:var(--text);font-weight:600;text-decoration:none}
a.main{border-color:var(--brand);background:var(--brand);color:#fff}
a:focus-visible{outline:3px solid var(--brand);outline-offset:2px}
[hidden]{display:none}
</style>
</head>
<body>
<main>
<img src="${BRAND.web.mark(256)}" alt="${BRAND.name}" width="88" height="88">
<h1 id="title">Your email is confirmed</h1>
<p id="text">Open the ${BRAND.name} app to continue.</p>
<a class="main" id="app" href="${APP_LINK}">Open the ${BRAND.name} app</a>
<a href="/login">Use ${BRAND.name} on the web</a>
</main>
<script>
(function () {
  var answer = new URLSearchParams(location.hash.slice(1));
  var phone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  var byId = function (id) { return document.getElementById(id); };
  if (answer.get('error') || answer.get('error_description')) {
    byId('title').textContent = 'This link no longer works';
    byId('text').textContent = 'It has expired or was already used. Go to the ${BRAND.name} app' + (phone ? '' : ' on your phone') + ' and log in. If your email is not confirmed yet, the app can send you a new link.';
  } else if (!phone) {
    byId('text').textContent = 'Go back to the ${BRAND.name} app on your phone to continue.';
  }
  byId('app').hidden = !phone;
  if (answer.get('access_token')) {
    history.replaceState(null, '', location.pathname);
    // After loading, so the page is complete behind the app. Some browsers only open an app after a tap: then the button does it.
    if (phone) addEventListener('load', function () { location.href = '${APP_LINK}'; });
  }
})();
</script>
</body>
</html>
`;

export function GET() {
  return new Response(page, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' },
  });
}
