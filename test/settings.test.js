import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHost, matchPatterns, parseSettings } from '../extension/settings.js';

test('parseHost normalises names and pasted URLs', () => {
  assert.equal(parseHost('Instagram.com'), 'instagram.com');
  assert.equal(parseHost('  www.tiktok.com '), 'tiktok.com');
  assert.equal(parseHost('https://www.reddit.com/r/all?x=1'), 'reddit.com');
  assert.equal(parseHost('localhost:8765'), 'localhost');
  assert.equal(parseHost('127.0.0.1'), '127.0.0.1');
});

test('parseHost rejects junk', () => {
  for (const bad of ['', 'youtube', 'not a site', 'ftp://', '*.example.com']) {
    assert.equal(parseHost(bad), null, bad);
  }
});

test('matchPatterns covers subdomains except for local hosts', () => {
  assert.deepEqual(matchPatterns(['x.com', 'localhost', '127.0.0.1']), [
    '*://x.com/*', '*://*.x.com/*', '*://localhost/*', '*://127.0.0.1/*',
  ]);
});

test('parseSettings converts minutes and dedupes hosts', () => {
  const { settings, errors } = parseSettings({
    hosts: 'instagram.com\nwww.instagram.com\n\ntiktok.com',
    limitMin: '15', warnMin: '0.5', cooldownMin: '45',
  });
  assert.equal(errors, undefined);
  assert.deepEqual(settings, {
    trackedHosts: ['instagram.com', 'tiktok.com'],
    limitMs: 15 * 60000, warnBeforeMs: 30000, cooldownMs: 45 * 60000, pounceStyle: 'close', catLook: 'black',
  });
});

test('parseSettings accepts the blocking styles and rejects others', () => {
  const base = { hosts: 'x.com', limitMin: 1, warnMin: 0, cooldownMin: 1 };
  assert.equal(parseSettings({ ...base, pounceStyle: 'sign' }).settings.pounceStyle, 'sign');
  assert.equal(parseSettings({ ...base, pounceStyle: 'cover' }).settings.pounceStyle, 'cover');
  assert.ok(parseSettings({ ...base, pounceStyle: 'explode' }).errors);
  assert.equal(parseSettings({ ...base, catLook: 'sphynx' }).settings.catLook, 'sphynx');
  assert.ok(parseSettings({ ...base, catLook: 'dog' }).errors);
});

test('parseSettings reports every problem', () => {
  const { errors, settings } = parseSettings({ hosts: 'nope', limitMin: '5', warnMin: '5', cooldownMin: '0' });
  assert.equal(settings, undefined);
  assert.equal(errors.length, 3);
  assert.deepEqual(parseSettings({ hosts: ' ', limitMin: 1, warnMin: 0, cooldownMin: 1 }).errors, ['Add at least one site.']);
});
