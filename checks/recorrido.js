// Shared scaffolding for scripted checks: names the step under way, turns what happened
// into {reached, ok, blocked, detail[, evidence]} and keeps the "down needs proof" rule.
const walls = /queue-it|sala de espera|estás en la cola|you are now in line|captcha|access denied|acceso denegado|request unsuccessful|pardon our interruption|attention required|verify you are human|verifica que eres humano|web application firewall|the requested url was rejected/i;
export const wallText = (text = '') => walls.test(text);

const data = new Set(['document', 'xhr', 'fetch']);

// A failed step plus a 5xx the site itself answered with is the only evidence of a fall.
export function failedStep({ step, reached, error, timeout }) {
  if (error) {
    const evidence = `HTTP ${error.status} de ${error.host}`;
    return { reached, ok: false, blocked: false, evidence, detail: `${error.host} respondió HTTP ${error.status} en el paso «${step}»` };
  }
  return { reached, ok: false, blocked: false, detail: `No se completó el paso «${step}»${timeout ? ': tiempo de espera agotado' : ''}` };
}

// run(at) drives the page: it sets at.step before each stage and at.reached once the site
// loads, and returns the detail sentence of a pass, or {unknown: 'why'} for an odd result.
export async function recorrido(page, hosts, run) {
  const at = { step: 'abrir la web', reached: false };
  let error;
  page.on('response', (response) => {
    if (response.status() < 500 || !data.has(response.request().resourceType())) return;
    const { hostname } = new URL(response.url());
    if (hosts.includes(hostname)) error ??= { status: response.status(), host: hostname };
  });
  const blocked = async () => !page.isClosed()
    && wallText(await page.locator('body').innerText({ timeout: 5000 }).catch(() => ''));
  try {
    const result = await run(at);
    if (typeof result === 'string') return { reached: true, ok: true, blocked: false, detail: result };
    if (await blocked()) return { reached: at.reached, ok: false, blocked: true, detail: `Bloqueo en el paso «${at.step}»` };
    return error ? failedStep({ ...at, error }) : { reached: at.reached, ok: false, blocked: false, detail: result.unknown };
  } catch (failure) {
    if (page.isClosed()) return { reached: at.reached, ok: false, blocked: false, detail: `Se cerró la página en el paso «${at.step}»` };
    if (await blocked()) return { reached: at.reached, ok: false, blocked: true, detail: `Bloqueo en el paso «${at.step}»` };
    return failedStep({ ...at, error, timeout: failure?.name === 'TimeoutError' });
  }
}
