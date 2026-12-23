// Runs a check in a real browser with the unpacked extension loaded.
// A fictional placeholder feed is served locally; *.instagram.com resolves to it, so no real site is touched.
// Don't use the computer while it runs: the extension only counts time while the browser window has focus.
// Needs openssl on the PATH (Git Bash has it).
// Usage: node <file>.mjs [path to a Chromium-based browser]; without a path it uses Playwright's Chromium.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EXT = path.resolve(import.meta.dirname, '../../extension');
const SHOTS = path.join(import.meta.dirname, 'screenshots');

const page = `<!doctype html><title>Fictional feed</title><body style="font:20px sans-serif;padding:40px">
<h1>Placeholder Feed</h1>${'<p>Post about a made-up sandwich.</p>'.repeat(30)}</body>`;

let ok = true;
export const log = (...a) => console.log(new Date().toISOString().slice(14, 19), ...a);
export const check = (cond, msg) => { log(cond ? 'PASS' : 'FAIL', msg); if (!cond) ok = false; };
export const shot = (name) => path.join(SHOTS, `${name}.png`);

export async function run(body) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-cat-'));
  let ctx, server;
  try {
    // instagram.com is HSTS-preloaded, so the feed needs https. The certificate is made fresh and thrown away.
    const key = path.join(tmp, 'key.pem'), cert = path.join(tmp, 'cert.pem');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', key, '-out', cert],
      { stdio: 'pipe', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
    server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (_, res) => res.end(page));
    await new Promise((resolve, reject) => server.once('error', reject).listen(8766, '127.0.0.1', resolve));
    ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
      executablePath: process.argv[2],
      headless: false,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: [
        `--disable-extensions-except=${EXT}`,
        `--load-extension=${EXT}`,
        '--host-resolver-rules=MAP *.instagram.com 127.0.0.1:8766, MAP instagram.com 127.0.0.1:8766',
        '--ignore-certificate-errors', '--window-position=0,0', '--window-size=900,700',
      ],
    });
    const ours = (w) => w.url().endsWith('/background.js');
    let sw = ctx.serviceWorkers().find(ours);
    sw ??= await ctx.waitForEvent('serviceworker', { predicate: ours, timeout: 15000 });
    log('extension loaded', new URL(sw.url()).host);
    await body(ctx, sw);
  } catch (e) {
    ok = false;
    console.error(e);
  } finally {
    // Edge can leave background processes that never let close() finish, so don't wait on it for ever.
    await Promise.race([ctx?.close(), new Promise((r) => setTimeout(r, 10000))]);
    server?.close();
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { log('could not remove', tmp); }
  }
  log(ok ? 'ALL PASSED' : 'SOME FAILED');
  process.exit(ok ? 0 : 1);
}
