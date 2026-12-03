#!/usr/bin/env node
// Smoke check: `npm test`. Serves the site, opens it in headless Chrome and fails on
// any console error, uncaught exception or failed request, from the title screen
// through the first steps of the walk.
//
// Uses an installed Chrome (set CHROME_PATH to pick the binary). WebGL runs on
// SwiftShader, so this needs no GPU.
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { startServer } from './dev-server.mjs';

// Generous: on a CI runner without a GPU the first frame takes about 15 seconds.
const TIMEOUT = 90_000;
const problems = [];
const check = (ok, message) => {
  if (!ok) problems.push(message);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
};

// The analytics tag lives in index.html, which is replaced wholesale when the game is
// updated. This catches an update that drops it.
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
check(/<script\b[^>]*\bsrc="\/_vercel\/insights\/script\.js"/.test(html), 'index.html loads the Vercel Web Analytics script');

const server = await startServer({ port: 0 });
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'],
});

const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  page.setDefaultTimeout(TIMEOUT);
  page.on('console', (msg) => msg.type() === 'error' && errors.push(`console error: ${msg.text()}`));
  page.on('pageerror', (err) => errors.push(`uncaught: ${err.message}`));
  page.on('requestfailed', (req) => errors.push(`request failed: ${req.url()} (${req.failure()?.errorText})`));
  page.on('response', (res) => res.status() >= 400 && errors.push(`HTTP ${res.status()}: ${res.url()}`));

  await page.goto(url, { waitUntil: 'load' });
  await page.locator('#enter').waitFor({ state: 'visible' });
  check(await page.locator('#fail').isHidden(), 'WebGL 2 started');
  check(await page.evaluate(() => typeof window.va === 'function'), 'analytics queue is defined');

  await page.locator('#enter').click();
  await page.locator('#hud').waitFor({ state: 'visible' });
  await page.locator('#title').waitFor({ state: 'hidden' });
  check(true, 'title screen gives way to the walk');

  const position = () => page.evaluate(() => [...window.__escher.player.pos]);
  const start = await position();
  await page.keyboard.down('KeyW');
  const moved = await page
    .waitForFunction((from) => Math.hypot(...window.__escher.player.pos.map((v, i) => v - from[i])) > 0.5, start)
    .then(() => true, () => false);
  await page.keyboard.up('KeyW');
  check(moved, `holding W walks (from ${start.map((v) => v.toFixed(2))} to ${(await position()).map((v) => v.toFixed(2))})`);

  if (process.env.SMOKE_SCREENSHOT) await page.screenshot({ path: process.env.SMOKE_SCREENSHOT });
} catch (err) {
  check(false, err.message.split('\n')[0]);
} finally {
  await browser.close();
  server.close();
}
check(errors.length === 0, `no console errors or failed requests${errors.length ? ':\n     ' + errors.join('\n     ') : ''}`);

if (problems.length) {
  console.error(`\n${problems.length} check(s) failed`);
  process.exit(1);
}
console.log('\nsmoke check passed');
