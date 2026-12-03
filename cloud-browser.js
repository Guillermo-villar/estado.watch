// Deterministic Playwright checks on a Browser Use Cloud browser (API v4 sessions, no LLM).
// Runtime-agnostic: the caller passes connect(cdpUrl), so Node uses playwright-core and
// the Worker uses @cloudflare/playwright (see cloudflare/worker.js).
import { api, apiError } from './browser.js';

export const sessionMinutes = 4;
export const flowDeadlineMs = 150000;
const heavy = new Set(['image', 'font', 'media']);
const tracking = /google-analytics|googletagmanager|doubleclick|adobedc|demdex|omtrdc|hotjar|dynatrace|ruxit|clarity\.ms|facebook|quantummetric|chatbot|\/rb_[0-9a-f-]+\?type=/i;

const sentence = (text) => typeof text === 'string'
  ? text.trim().replace(/\s+/g, ' ').replace(/\.+$/, '').slice(0, 200)
  : '';

// A public "down" needs positive evidence quoted from the site; anything else is unknown.
export function checkSample(result, { at = new Date().toISOString(), ms = 0 } = {}) {
  const sample = (state, detail) => ({ at, state, ms, detail });
  const valid = result && typeof result === 'object'
    && ['reached', 'ok', 'blocked'].every((field) => typeof result[field] === 'boolean');
  if (!valid) return sample('unknown', 'La comprobación no devolvió un resultado válido');
  const detail = sentence(result.detail);
  if (result.blocked) return sample('unknown', detail ? `Bloqueo o captcha: ${detail}` : 'Bloqueo o captcha');
  if (!result.reached) return sample('unknown', detail || 'No se llegó a cargar la web');
  if (result.ok) return sample('up', detail || 'Recorrido completado');
  if (sentence(result.evidence)) return sample('down', detail || `La web muestra «${sentence(result.evidence)}»`);
  return sample('unknown', detail || 'El recorrido no se completó');
}

async function call(path, { key, request, method = 'GET', body }) {
  return request(api + path, {
    method,
    signal: AbortSignal.timeout(20000),
    headers: {
      'X-Browser-Use-API-Key': key,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

const failed = (detail) => ({ reached: false, ok: false, blocked: false, detail });
const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : null);

// Runs flow(page, context) on a fresh session and always stops it.
// Resolves to {result, ms, seconds, mb, costUsd, session}; never throws.
// onSession(id) fires as soon as the session exists, so callers can stop it on signals.
export async function runCloudCheck(flow, {
  key, connect, proxy = null, request = fetch, metadata, deadlineMs = flowDeadlineMs, setup, onSession,
  measure = true,
} = {}) {
  const start = Date.now();
  const state = { session: null, browser: null, ms: 0 };
  let result;
  try {
    result = await drive(flow, state, { key, connect, proxy, request, metadata, deadlineMs, setup, onSession });
  } catch (error) {
    result = failed(`Error inesperado al preparar el navegador: ${sentence(String(error?.message ?? error)).slice(0, 120)}`);
  } finally {
    await state.browser?.close().catch(() => {});
    if (state.session?.id) await stopSession(state.session.id, { key, request });
  }
  const id = state.session?.id ?? null;
  return { result, ms: state.ms, seconds: (Date.now() - start) / 1000, session: id, ...(measure ? await usage(id, { key, request }) : { mb: null, costUsd: null }) };
}

export async function stopSession(id, { key, request = fetch }) {
  try {
    const response = await call(`/browsers/${encodeURIComponent(id)}`, {
      key, request, method: 'PATCH', body: { action: 'stop' },
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

async function drive(flow, state, { key, connect, proxy, request, metadata, deadlineMs, setup, onSession }) {
  const response = await call('/browsers', {
    key, request, method: 'POST',
    body: {
      proxyCountryCode: proxy,
      timeout: sessionMinutes,
      solveCaptchas: false,
      ...(metadata ? { metadata } : {}),
    },
  }).catch(() => null);
  if (!response?.ok) {
    await response?.body?.cancel();
    return failed(`No se pudo iniciar el navegador en la nube: ${apiError(response?.status)}`);
  }
  state.session = await response.json().catch(() => null);
  if (!state.session?.id || !state.session?.cdpUrl) return failed('Browser Use no devolvió una sesión de navegador');
  onSession?.(state.session.id);
  try {
    state.browser = await connect(state.session.cdpUrl);
  } catch {
    return failed('No se pudo conectar con el navegador en la nube (CDP)');
  }
  let lost = false;
  state.browser.on('disconnected', () => { lost = true; });
  const context = state.browser.contexts()[0] ?? await state.browser.newContext();
  await context.route('**/*', (route) => {
    const request = route.request();
    if (heavy.has(request.resourceType()) || tracking.test(request.url())) return route.abort();
    return route.fallback();
  });
  // The hosted browser runs on US time; Spanish date pickers shift days without this.
  const madrid = (page) => context.newCDPSession(page)
    .then((cdp) => cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/Madrid' }))
    .catch(() => {});
  context.on('page', madrid);
  // Sites such as the Cl@ve gateway pick their language from this header.
  await context.setExtraHTTPHeaders({ 'Accept-Language': 'es-ES,es;q=0.9' });
  await setup?.(context);
  const page = context.pages()[0] ?? await context.newPage();
  await madrid(page);
  const flowStart = Date.now();
  let timer, result;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => resolve(failed(`El recorrido superó el límite de ${deadlineMs / 1000} s`)), deadlineMs);
  });
  try {
    result = await Promise.race([flow(page, context), deadline]);
  } catch (error) {
    result = failed(`Error inesperado en el recorrido: ${sentence(String(error?.message ?? error)).slice(0, 120)}`);
  } finally {
    clearTimeout(timer);
    state.ms = Date.now() - flowStart;
  }
  return lost && !result?.ok ? failed('Se perdió la conexión con el navegador en la nube') : result;
}

// Traffic and cost settle a few seconds after the stop.
async function usage(id, { key, request }) {
  if (!id) return { mb: null, costUsd: null };
  for (let tries = 0; tries < 4; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    try {
      const response = await call(`/browsers/${encodeURIComponent(id)}`, { key, request });
      if (!response.ok) { await response.body?.cancel(); continue; }
      const info = await response.json();
      const mb = number(info.proxyUsedMb);
      if (info.status !== 'stopped' || mb === null) continue;
      const cost = (number(info.proxyCost) ?? 0) + (number(info.browserCost) ?? 0);
      return { mb: Math.round(mb * 100) / 100, costUsd: Math.round(cost * 10000) / 10000 };
    } catch {}
  }
  return { mb: null, costUsd: null };
}
