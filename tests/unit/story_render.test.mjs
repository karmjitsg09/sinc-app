// Unit tests for the sums behind the story editor (src/lib/storyRender.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_EDIT, MAX_ZOOM, frameRatio, outputSize, placePhoto, settle, wrapText, inkOn } from '../../src/lib/storyRender.ts';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('a photo always covers the whole frame, turned or not', () => {
  for (const shape of ['story', 'portrait', 'square', 'original']) {
    for (const turns of [0, 1, 2, 3]) {
      for (const [w, h] of [[4000, 3000], [3000, 4000], [500, 2000], [100, 100]]) {
        const edit = { ...NO_EDIT, shape, turns };
        const ratio = frameRatio(edit, w, h);
        const at = placePhoto(edit, w, h, ratio * 1000, 1000);
        assert.ok(at.width >= ratio * 1000 - 1e-6 && at.height >= 1000 - 1e-6);
      }
    }
  }
});

test('moving stops at the edge of the photo', () => {
  const landscape = settle({ ...NO_EDIT, shape: 'square', x: 5, y: 5 }, 2000, 1000);
  near(landscape.x, 0.5); // twice as wide as the frame: half a frame to spare on each side
  near(landscape.y, 0);
  const zoomed = settle({ ...NO_EDIT, shape: 'square', zoom: 2, x: -9, y: -9 }, 1000, 1000);
  near(zoomed.x, -0.5);
  near(zoomed.y, -0.5);
});

test('zoom and turns stay in range', () => {
  assert.equal(settle({ ...NO_EDIT, zoom: 99 }, 10, 10).zoom, MAX_ZOOM);
  assert.equal(settle({ ...NO_EDIT, zoom: 0.1 }, 10, 10).zoom, 1);
  assert.equal(settle({ ...NO_EDIT, turns: 4 }, 10, 10).turns, 0);
  assert.equal(settle({ ...NO_EDIT, turns: -1 }, 10, 10).turns, 3);
});

test('the finished picture fits in 1080 by 1920', () => {
  assert.deepEqual(outputSize(9 / 16), { width: 1080, height: 1920 });
  assert.deepEqual(outputSize(1), { width: 1080, height: 1080 });
  assert.deepEqual(outputSize(4 / 5), { width: 1080, height: 1350 });
  assert.deepEqual(outputSize(0.25), { width: 480, height: 1920 });
  assert.deepEqual(outputSize(4096), { width: 1080, height: 1 });
  assert.deepEqual(outputSize(1 / 4096), { width: 1, height: 1920 });
  assert.equal(frameRatio({ ...NO_EDIT, shape: 'original', turns: 1 }, 300, 600), 2);
});

test('text wraps at words, keeps line breaks and cuts words that are too long', () => {
  const wrap = (text, max) => wrapText(text, max, (s) => [...s].length);
  assert.deepEqual(wrap('one two three', 7), ['one two', 'three']);
  assert.deepEqual(wrap('a\n\nb', 5), ['a', '', 'b']);
  assert.deepEqual(wrap('abcdefgh ij', 3), ['abc', 'def', 'gh', 'ij']);
  assert.deepEqual(wrap('🎉🎉🎉', 2), ['🎉🎉', '🎉']);
});

test('letters on a colour are readable', () => {
  assert.equal(inkOn('#ffffff'), '#111111');
  assert.equal(inkOn('#ffd84d'), '#111111');
  assert.equal(inkOn('#111111'), '#ffffff');
  assert.equal(inkOn('#e5484d'), '#ffffff');
});
