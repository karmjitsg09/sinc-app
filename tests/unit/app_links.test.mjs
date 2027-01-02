// @names, #tags and web addresses in posts and comments.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textParts } from '../../src/lib/appLinks.ts';

test('names, tags and addresses are found, everything else stays as it was', () => {
  assert.deepEqual(textParts('Hi @ana_1, see #WebDev at https://x.test/a#b?c=@d.'), ['Hi ', { member: 'ana_1' }, ', see ', { tag: 'WebDev' }, ' at ', { url: 'https://x.test/a#b?c=@d' }, '.']);
  assert.deepEqual(textParts('@a.b.'), [{ member: 'a.b' }, '.']);
  assert.deepEqual(textParts('(@ana) @bo'), ['(', { member: 'ana' }, ') ', { member: 'bo' }]);
  assert.deepEqual(textParts('#தமிழ் #2027goals'), [{ tag: 'தமிழ்' }, ' ', { tag: '2027goals' }]);
  for (const plain of ['me@mail.test', 'a/@b', 'C# and F#', 'issue #12', '&#39;', '@', '@@x', '# no', '']) assert.deepEqual(textParts(plain), plain ? [plain] : [], plain);
});
