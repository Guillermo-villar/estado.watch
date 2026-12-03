// Real-browser checks through Browser Use Cloud (API v4). Runtime-agnostic: no node: imports.
export const api = 'https://api.browser-use.com/api/v4';
export const deadlineMs = 20 * 60000;
export const defaults = { model: 'bu-4.0-mini', maxCostUsd: 0.3, proxyCountryCode: 'es' };
export const outputSchema = {
  type: 'object',
  properties: {
    reached: { type: 'boolean' },
    ok: { type: 'boolean' },
    blocked: { type: 'boolean' },
    detail: { type: 'string' },
  },
  required: ['reached', 'ok', 'blocked', 'detail'],
};
const finals = new Set(['completed', 'failed', 'cancelled']);
const madridDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit'
});

export function intervalMinutes(value) {
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes >= 30 ? minutes : 60;
}

// Calendar arithmetic on the Madrid date avoids DST off-by-one at night.
export function renderTask(task, now = Date.now()) {
  const day = new Date(madridDay.format(now) + 'T12:00:00Z');
  day.setUTCDate(day.getUTCDate() + 7);
  const [y, m, d] = day.toISOString().slice(0, 10).split('-');
  return task.replaceAll('{{fecha}}', `${d}/${m}/${y}`);
}

export function runBody(flow, { now = Date.now(), metadata } = {}) {
  return {
    task: renderTask(flow.task, now),
    model: flow.model ?? defaults.model,
    maxCostUsd: flow.maxCostUsd ?? defaults.maxCostUsd,
    outputSchema,
    ...(metadata ? { metadata } : {}),
    browserSettings: { proxyCountryCode: defaults.proxyCountryCode },
  };
}

async function call(path, { key, request = fetch, method = 'GET', body }) {
  return request(api + path, {
    method,
    signal: AbortSignal.timeout(15000),
    headers: {
      'X-Browser-Use-API-Key': key,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

export function apiError(status) {
  if (status === 402) return 'Sin saldo en Browser Use';
  if (status === 401 || status === 403) return 'Browser Use rechazó la clave';
  if (status === 404) return 'Browser Use no encontró la ejecución';
  if (status === 422) return 'Browser Use rechazó la petición (HTTP 422)';
  if (status === 429) return 'Límite de ejecuciones de Browser Use';
  return status ? `Browser Use no respondió (HTTP ${status})` : 'Browser Use no respondió';
}

// Resolves to {id} or {status, error, retryAfterMs}; never throws.
export async function createRun(flow, { key, request, now = Date.now(), metadata }) {
  try {
    const response = await call('/runs', {
      key, request, method: 'POST', body: runBody(flow, { now, metadata }),
    });
    if (response.ok) {
      const run = await response.json();
      if (typeof run?.id === 'string') return { id: run.id };
      return { status: response.status, error: 'Browser Use no devolvió la ejecución' };
    }
    await response.body?.cancel();
    const retry = Number(response.headers.get('Retry-After'));
    return {
      status: response.status,
      error: apiError(response.status),
      ...(response.status === 429 && retry > 0 ? { retryAfterMs: retry * 1000 } : {}),
    };
  } catch {
    return { status: 0, error: apiError(0) };
  }
}

// Resolves to {status} or {httpStatus}; never throws.
export async function runStatus(id, { key, request }) {
  try {
    const response = await call(`/runs/${encodeURIComponent(id)}/status`, { key, request });
    if (!response.ok) {
      await response.body?.cancel();
      return { httpStatus: response.status };
    }
    return { status: (await response.json())?.status };
  } catch {
    return { httpStatus: 0 };
  }
}

// Resolves to the run object or null.
export async function readRun(id, { key, request }) {
  try {
    const response = await call(`/runs/${encodeURIComponent(id)}`, { key, request });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    return await response.json();
  } catch {
    return null;
  }
}

export async function cancelRun(id, { key, request }) {
  try {
    const response = await call(`/runs/${encodeURIComponent(id)}/cancel`, {
      key, request, method: 'POST',
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

const sentence = (text) => typeof text === 'string'
  ? text.trim().replace(/\s+/g, ' ').replace(/\.+$/, '').slice(0, 200)
  : '';
const joined = (reason, text) => (sentence(text) ? `${reason}: ${sentence(text)}` : reason);

// Only a completed run that reached the site can say anything about the site itself.
export function runSample(run, at = new Date().toISOString()) {
  const ms = Number(run?.durationSeconds) >= 0 ? Math.round(run.durationSeconds * 1000) : 0;
  const sample = (state, detail) => ({ at, state, ms, detail });
  if (run?.status === 'cancelled') return sample('unknown', 'Ejecución cancelada en Browser Use');
  if (run?.status === 'failed') {
    return sample('unknown', /cost|budget|spend|credit/i.test(String(run.error ?? ''))
      ? 'Se alcanzó el límite de gasto de la ejecución'
      : 'El agente no completó el recorrido');
  }
  if (run?.status !== 'completed') return sample('unknown', 'El agente no completó el recorrido');
  const out = run.output;
  const valid = out && typeof out === 'object'
    && ['reached', 'ok', 'blocked'].every((field) => typeof out[field] === 'boolean');
  if (!valid) return sample('unknown', 'El agente no devolvió un resultado válido');
  if (out.blocked) return sample('unknown', joined('Bloqueo o captcha', out.detail));
  if (!out.reached) return sample('unknown', joined('El agente no llegó a cargar la web', out.detail));
  if (out.ok) return sample('up', sentence(out.detail) || 'Recorrido completado');
  return sample('down', sentence(out.detail) || 'El recorrido no se pudo completar en la web');
}

// One scheduler tick for one check. `state` is the stored {run, started} or undefined.
// Returns {sample?, started?, next?}: `started` is the start of the run that produced
// the sample, `next` the state to store (undefined means unchanged).
export async function advance({ service, flow, state, now, intervalMs, key, request, reserve }) {
  const at = new Date(now).toISOString();
  const options = { key, request };
  if (state?.run) {
    const done = { run: null, started: state.started };
    const polled = await runStatus(state.run, options);
    if (finals.has(polled.status)) {
      const run = await readRun(state.run, options);
      if (run) return { sample: runSample({ ...run, status: polled.status }, at), started: state.started, next: done };
    } else if (polled.httpStatus === 404) {
      return { sample: { at, state: 'unknown', ms: 0, detail: apiError(404) }, started: state.started, next: done };
    }
    if (now - state.started < deadlineMs) return {};
    await cancelRun(state.run, options);
    return {
      sample: { at, state: 'unknown', ms: now - state.started, detail: 'El recorrido superó el tiempo límite de 20 minutos' },
      started: state.started,
      next: done,
    };
  }
  if (state && now - state.started < intervalMs) return {};
  // Record the attempt before paying for it: if storage is failing, no run is created,
  // so a broken database cannot start a new paid run on every tick.
  await reserve?.({ run: null, started: now });
  const created = await createRun(flow, { key, request, now, metadata: { check: service.id } });
  if (created.id) return { next: { run: created.id, started: now } };
  // Push the next attempt back when Retry-After exceeds the regular interval.
  const delay = Math.max(0, (created.retryAfterMs ?? 0) - intervalMs);
  return {
    sample: { at, state: 'unknown', ms: 0, detail: created.error },
    started: now,
    next: { run: null, started: now + delay },
  };
}

// Browser checks run only with a key and a flow definition for them.
export function browserChecks(services, flows, key) {
  if (!key) return [];
  return services.filter((service) => service.kind === 'browser' && flows?.[service.flow]?.task);
}
