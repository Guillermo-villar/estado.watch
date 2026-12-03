import { services } from '../catalog.js';
import sites from '../sites.json';
import { probeAll } from '../monitor.js';
import { connect } from '@cloudflare/playwright';
import { intervalMinutes } from '../browser.js';
import { checkSample, runCloudCheck } from '../cloud-browser.js';
import renfeBusqueda from '../checks/renfe-busqueda.js';
import claveAcceso from '../checks/clave-acceso.js';
import adifSalidas from '../checks/adif-salidas.js';
import sepeCita from '../checks/sepe-cita.js';
import dgtCita from '../checks/dgt-cita.js';
import justiciaGerenciaCita from '../checks/justicia-gerencia-cita.js';
import educacionCita from '../checks/educacion-cita.js';
import registroCivilMadrid from '../checks/registro-civil-madrid.js';
import barcelonaPadron from '../checks/barcelona-padron.js';

import { longOutageDays, recordBrowserOutage, recordOutage, threeHours } from '../outages.js';

const tickMs = 300000;
const httpChecks = services.filter(service => service.kind !== 'browser');
const intervalMs = env => intervalMinutes(env.BROWSER_INTERVAL_MINUTES) * 60000;

const localDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit'
});
const save = `INSERT INTO daily(id,url,day,up,down,unknown,tick,at,state,ms,detail)
  VALUES(?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(id,url,day) DO UPDATE SET
    up=daily.up+excluded.up, down=daily.down+excluded.down,
    unknown=daily.unknown+excluded.unknown, tick=excluded.tick,
    at=excluded.at,state=excluded.state,ms=excluded.ms,detail=excluded.detail
  WHERE excluded.tick>daily.tick`;

const daily = (env, service, sample, tick) => env.DB.prepare(save).bind(service.id, service.url,
  localDay.format(new Date(sample.at)), Number(sample.state === 'up'),
  Number(sample.state === 'down'), Number(sample.state === 'unknown'),
  tick, sample.at, sample.state, sample.ms, sample.detail);

const scripts = {
  'renfe-busqueda': renfeBusqueda,
  'clave-acceso': claveAcceso,
  'adif-salidas': adifSalidas,
  'sepe-cita': sepeCita,
  'dgt-cita': dgtCita,
  'justicia-gerencia-cita': justiciaGerenciaCita,
  'educacion-cita': educacionCita,
  'registro-civil-madrid': registroCivilMadrid,
  'barcelona-padron': barcelonaPadron,
};
// Scripted browser checks need a Browser Use key and a script bundled here.
const browserChecks = env => env.BROWSER_USE_API_KEY
  ? services.filter(service => service.kind === 'browser' && scripts[service.check]) : [];
// @cloudflare/playwright expects a Browser Rendering binding; this stands in for one and
// opens the CDP WebSocket of a Browser Use Cloud browser instead.
const cloudBrowser = cdpUrl => connect(
  { fetch: () => fetch(cdpUrl.replace(/^ws/, 'http'), { headers: { Upgrade: 'websocket' } }) },
  { sessionId: 'browser-use', persistent: true });

// Deterministic Playwright scripts, run whole on the ticks that open each interval.
async function browserRound(env, tick) {
  const every = intervalMs(env);
  const checks = Math.floor(tick / tickMs) % Math.round(every / tickMs) ? [] : browserChecks(env);
  const rows = await Promise.all(checks.map(async service => {
    const at = new Date().toISOString();
    const run = await runCloudCheck(scripts[service.check], { key: env.BROWSER_USE_API_KEY,
      connect: cloudBrowser, metadata: { check: service.id }, measure: false });
    const sample = checkSample(run.result, { at, ms: run.ms });
    return sample.state === 'down'
      ? [daily(env, service, sample, tick),
        env.DB.prepare(recordBrowserOutage).bind(service.id, service.url, tick, every + tickMs)]
      : [daily(env, service, sample, tick)];
  }));
  return rows.flat();
}

export default {
  async scheduled(event, env) {
    const tick = event.scheduledTime;
    const samples = await probeAll(httpChecks);
    const rows = httpChecks.map((service, index) => {
      const sample = samples[index];
      const row = daily(env, service, sample, tick);
      return sample.state === 'down'
        ? [row, env.DB.prepare(recordOutage).bind(service.id, service.url, tick)]
        : [row];
    });
    rows.push(env.DB.prepare('DELETE FROM daily WHERE day < ?')
      .bind(localDay.format(tick - 30 * 86400000)));
    rows.push(env.DB.prepare('DELETE FROM outages WHERE end < ?').bind(tick - 31 * 86400000));
    await env.DB.batch(rows.flat());
    try {
      const browser = await browserRound(env, tick);
      if (browser.length) await env.DB.batch(browser);
    } catch (error) {
      console.error('Error en las comprobaciones con navegador', error);
    }
  },

  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/api/status') return env.ASSETS.fetch(request);
    if (!['GET','HEAD'].includes(request.method)) {
      return new Response(null, {status: 405, headers: {Allow: 'GET, HEAD'}});
    }
    const [{results}, totals, outages] = await env.DB.batch([
      env.DB.prepare('SELECT * FROM daily ORDER BY day'),
      env.DB.prepare('SELECT * FROM lifetime'),
      env.DB.prepare('SELECT * FROM outages WHERE end-start > ?').bind(threeHours)
    ]);
    const browserSeconds = intervalMs(env) / 1000;
    const visible = [...httpChecks, ...browserChecks(env)];
    const catalog = services.filter(service => visible.includes(service)).map(service => {
      const site = sites[service.siteId];
      const history = results.filter(row => row.id === service.id && row.url === service.url);
      const total = totals.results.find(row => row.id === service.id && row.url === service.url);
      const lifetime = total ? {since:total.since,up:total.up,down:total.down,unknown:total.unknown} : null;
      const last = history.at(-1);
      const samples = last ? [{at:last.at,state:last.state,ms:last.ms,detail:last.detail}] : [];
      const kind = service.kind === 'browser' ? 'browser' : 'http';
      return { ...service, kind, intervalSeconds: kind === 'browser' ? browserSeconds : 300,
        siteName:site.name, siteUrl:site.url, siteLogo:site.logo,
        longOutageDays: longOutageDays(outages.results.filter(row => row.id === service.id && row.url === service.url)),
        lifetime, samples, daily:history.map(({day,up,down,unknown}) => ({day,up,down,unknown})) };
    });
    return new Response(request.method === 'HEAD' ? null : JSON.stringify({
      generatedAt:new Date().toISOString(), intervalSeconds:300, services:catalog
    }), {headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'public, max-age=30'}});
  }
};
