// Link previews: which addresses the server may talk to, and what it reads from a page.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';
import { getLinkPreview, isPublicAddress, publicLookup, publicUrl, readMeta } from '../../src/lib/linkPreviewServer.ts';

test('only public addresses are allowed', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPublicAddress(ip), true, ip);
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
    '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'example.com', '']) assert.equal(isPublicAddress(ip), false, ip);
});

test('addresses that lead inside, or carry a login or port, are refused', () => {
  for (const url of ['https://example.com/a?b=1', 'http://example.com']) assert.ok(publicUrl(url), url);
  for (const url of ['http://localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://017700000001/', 'http://[::1]/', 'http://[::ffff:169.254.169.254]/', 'http://metadata.google.internal/',
    'http://printer.local/', 'http://intranet/', 'https://example.com:8080/', 'https://a:b@example.com/', 'file:///etc/passwd', 'ftp://example.com/', 'not a link']) assert.equal(publicUrl(url), null, url);
  // Redirects go through the same check.
  assert.equal(publicUrl('http://169.254.169.254/latest', 'https://example.com/'), null);
  assert.equal(publicUrl('/next', 'https://example.com/a').href, 'https://example.com/next');
});

test('a name that leads to this computer is refused when connecting', async () => {
  assert.equal(await getLinkPreview('http://localtest.me/'), null);
  assert.equal(await getLinkPreview('http://127.0.0.1:3100/'), null);
});

test('a connection is only ever given the public addresses of a name', async () => {
  const v4 = (address) => ({ address, family: 4 });
  const given = (addresses) => new Promise((resolve) => {
    mock.method(dns, 'lookup', (_host, _options, done) => done(null, addresses));
    syncBuiltinESMExports();
    publicLookup('example.com', { all: true }, (err, found) => resolve(err ? 'refused' : found));
  });
  try {
    assert.deepEqual(await given([{ address: '64:ff9b::87eb:9590', family: 6 }, v4('135.235.149.144')]), [v4('135.235.149.144')]);
    assert.deepEqual(await given([v4('127.0.0.1'), v4('8.8.8.8')]), [v4('8.8.8.8')]);
    assert.equal(await given([v4('127.0.0.1'), v4('10.0.0.1')]), 'refused');
    assert.equal(await given([]), 'refused');
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('the title, description and picture of a page', () => {
  const html = `<head><title>Plain</title>
    <meta content='Tom &amp; Jerry&#39;s &quot;day&quot;' property="og:title"><meta name="description" content="About   it&hellip;">
    <meta property="og:image" content="/img/a.png?x=1&amp;y=2"><meta property="og:site_name" content="bank.example"></head>`;
  assert.deepEqual(readMeta(html, 'https://www.example.com/p'), { title: `Tom & Jerry's "day"`, description: 'About it…', site: 'example.com', imageUrl: 'https://example.com/img/a.png?x=1&y=2'.replace('//example', '//www.example') });
  assert.equal(readMeta('<title>Only a title</title>', 'https://example.com/').title, 'Only a title');
  assert.equal(readMeta('<p>Nothing</p>', 'https://example.com/'), null);
  assert.equal(readMeta('<title>x</title><meta property="og:image" content="http://192.168.0.1/a.png">', 'https://example.com/').imageUrl, null);
  assert.equal(readMeta(`<title>${'a'.repeat(900)}</title>`, 'https://example.com/').title.length, 160);
});
