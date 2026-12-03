// Run one deterministic Playwright check on Browser Use Cloud and print its sample:
//   BROWSER_USE_API_KEY=... node check-run.js renfe-busqueda [--proxy es]
// Debug switches, off unless set: CHECK_ABORT=<regex> aborts matching requests to provoke
// the site's failure screen; CHECK_SHOT=<file.png> saves the final page (keep it outside the repo).
import { chromium } from 'playwright-core';
import { checkSample, runCloudCheck, stopSession } from './cloud-browser.js';

const [name] = process.argv.slice(2);
const flag = process.argv.indexOf('--proxy');
const proxy = flag > 0 ? process.argv[flag + 1] ?? 'es' : null;
const key = process.env.BROWSER_USE_API_KEY;
if (!/^[a-z0-9-]+$/.test(name ?? '')) throw new Error('Uso: node check-run.js <comprobación> [--proxy es]');
if (!key) throw new Error('Falta BROWSER_USE_API_KEY');
const { default: flow } = await import(`./checks/${name}.js`);

let session;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (session) await stopSession(session, { key });
    process.exit(130);
  });
}

const abort = process.env.CHECK_ABORT ? new RegExp(process.env.CHECK_ABORT) : null;
const shot = process.env.CHECK_SHOT;
const at = new Date().toISOString();
const run = await runCloudCheck(async (page) => {
  try {
    return await flow(page);
  } finally {
    if (shot) await page.screenshot({ path: shot, timeout: 10000 }).catch(() => {});
  }
}, {
  key,
  connect: (url) => chromium.connectOverCDP(url, { timeout: 30000 }),
  proxy,
  metadata: { check: name },
  onSession: (id) => { session = id; },
  setup: abort && ((context) => context.route(abort, (route) => route.abort())),
});
console.error(`Sesión ${run.session ?? '-'}: ${run.seconds.toFixed(1)} s, ${run.mb ?? '?'} MB, ${run.costUsd ?? '?'} USD`);
console.log(JSON.stringify({ ...checkSample(run.result, { at, ms: run.ms }), mb: run.mb, proxy }));
