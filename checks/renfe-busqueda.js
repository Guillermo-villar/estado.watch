// Renfe train search, Madrid -> Barcelona one way, one adult, a week ahead.
// Drives renfe.com's search form into venta.renfe.com and stops at the results list:
// it never clicks a train, a fare or anything past the list. Receives a Playwright page.
import { renderTask } from '../browser.js';

export const startUrl = 'https://www.renfe.com/es/es';
const origin = 'MADRID (TODAS)';
const destination = 'BARCELONA (TODAS)';
const resultsMs = 45000;

// Same calendar arithmetic as the agent flows: Madrid's today + 7 days.
export function travelDate(now = Date.now()) {
  const label = renderTask('{{fecha}}', now);
  const [day, month, year] = label.split('/').map(Number);
  return { day, month, year, label, iso: label.split('/').reverse().join('-') };
}

const time = /\b([01]?\d|2[0-3]):([0-5]\d)\b/;
const price = /(\d{1,3}(?:\.\d{3})*,\d{2})\s*€/;
const euros = (text) => Number(text.replaceAll('.', '').replace(',', '.'));

// Rows are the visible texts of result list items; only rows with a time count as trains.
export function summarize(rows) {
  const trains = rows.map((row) => row.replace(/\s+/g, ' ').trim()).filter((row) => time.test(row));
  const priced = trains.map((row) => row.match(price)?.[1]).filter(Boolean);
  if (!trains.length || !priced.length) return null;
  const lowest = priced.reduce((a, b) => (euros(b) < euros(a) ? b : a));
  const [, h, m] = trains[0].match(time);
  return { count: trains.length, first: `${h.padStart(2, '0')}:${m}`, lowest: `${lowest} €` };
}

export function resultsDetail({ count, first, lowest }) {
  return `${count} ${count === 1 ? 'tren' : 'trenes'}; el primero sale a las ${first}, desde ${lowest}`;
}

// Renfe's own failure wording, read only once the search is under way. Narrow on purpose:
// an unseen message falls to unknown. venta's error modal may sit anywhere on the page;
// the rest only counts inside the results panel, away from notices and banners.
const modal = /se han encontrado los siguientes errores:?\s*[^\n]*/i;
const failures = [
  /no (?:hay|existen|se han encontrado|se encontraron) trenes[^.\n]*/i,
  /no hay (?:plazas|disponibilidad)[^.\n]*/i,
  /servicio no disponible[^.\n]*/i,
  /(?:se ha producido|ha ocurrido|ocurrió) un error[^.\n]*/i,
  /error (?:técnico|del sistema|en el sistema)[^.\n]*/i,
  /\b[A-Z]\d{3}\b[^.\n]*(?:error|disponible|inténtelo|inténtalo)[^.\n]*/,
];
export function renfeFailure({ page = '', panel = '' } = {}) {
  const quote = (match) => match[0].trim().replace(/\s+/g, ' ').slice(0, 140);
  // The modal's close button sits between its title and its message.
  const heading = page.replace(/^[ \t]*[×✕][ \t]*$/gm, '').match(modal);
  if (heading) return quote(heading);
  for (const pattern of failures) {
    const match = panel.match(pattern);
    if (match) return quote(match);
  }
  return null;
}

// What venta's DWR error modal says when no reply arrived at all: the probe's own network
// produces the same words, so on their own they are not evidence against Renfe.
const transport = /empty reply|no data received|incomplete reply|timed? ?out|failed to fetch|network error/i;

// Turns quoted failure text into a result; status is a 5xx Renfe answered with, if any.
export function failureResult(failure, { status, reached = true } = {}) {
  const http = status >= 500 ? ` (HTTP ${status})` : '';
  if (transport.test(failure) && !http) {
    return { reached, ok: false, blocked: false, detail: `Renfe mostró «${failure}» sin respuesta de error de su servidor (posible fallo de red de la sonda)` };
  }
  return { reached, ok: false, blocked: false, evidence: failure, detail: `Renfe muestra «${failure}» al buscar trenes${http}` };
}

const walls = /queue-it|sala de espera|estás en la cola|you are now in line|captcha|access denied|acceso denegado|request unsuccessful|pardon our interruption|attention required|verify you are human|verifica que eres humano/i;
export function wallPage({ url = '', text = '' }) {
  return /queue-it\.net|queue\.renfe/i.test(url) || walls.test(text);
}

// Polls an async condition; resolves true once it holds, false at the deadline.
async function until(condition, ms) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (await condition().catch(() => false)) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

const visibleText = (locator) => locator.innerText({ timeout: 5000 }).catch(() => '');

async function blocked(page) {
  if (await page.locator('iframe[src*="recaptcha/api2/bframe"]').first().isVisible().catch(() => false)) return true;
  return wallPage({ url: page.url(), text: await visibleText(page.locator('body')) });
}

export default async function renfeBusqueda(page, { now = Date.now() } = {}) {
  const date = travelDate(now);
  let step = 'abrir renfe.com';
  let reached = false;
  let status;
  const unknown = (detail) => ({ reached, ok: false, blocked: false, detail });
  page.on('response', (response) => {
    if (response.status() >= 500 && new URL(response.url()).hostname === 'venta.renfe.com') status = response.status();
  });
  try {
    await page.addLocatorHandler(page.locator('#onetrust-reject-all-handler'), (button) => button.click());
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    reached = true;

    step = 'elegir origen';
    await pickStation(page, '#search-formInputOrigin', 'Madrid', origin);
    step = 'elegir destino';
    await pickStation(page, '#search-formInputDestination', 'Barcelona', destination);

    step = 'elegir la fecha';
    await pickDate(page, date);
    const shown = await page.locator('#departureDate').inputValue({ timeout: 5000 });
    if (!shown.includes(String(date.day).padStart(2, '0'))) return unknown(`El calendario marcó «${shown}» en lugar del ${date.label}`);

    step = 'pulsar buscar';
    await page.locator('#submitButton').click({ timeout: 10000 });
    await page.waitForURL(/buscador-billetes|venta\.renfe\.com/, { timeout: 30000 });

    // Some handoffs stop on an intermediate form that defaults to a return trip.
    if (/buscador-billetes/.test(page.url())) {
      step = 'buscar billetes en el buscador intermedio';
      const iso = new URL(page.url()).searchParams.get('departure-date');
      if (iso && iso !== date.iso) return unknown(`El buscador recibió la fecha ${iso} en lugar de ${date.iso}`);
      const oneWay = page.locator('input#radio-departure');
      if (!await oneWay.isChecked({ timeout: 15000 })) {
        await page.locator('label', { hasText: /^\s*Solo ida\s*$/ }).click({ timeout: 10000 });
        await until(() => oneWay.isChecked(), 5000);
      }
      await page.locator('#submitButton:enabled').click({ timeout: 15000 });
      await page.waitForURL(/venta\.renfe\.com/, { timeout: 30000 });
    }

    step = 'cargar la lista de trenes';
    const list = page.getByRole('list').getByRole('listitem')
      .filter({ hasText: time }).filter({ hasText: price });
    const end = Date.now() + resultsMs;
    while (Date.now() < end) {
      if (await list.count()) break;
      if (await blocked(page)) return { reached, ok: false, blocked: true, detail: 'Renfe mostró una sala de espera o un captcha antes de la lista de trenes' };
      const failure = renfeFailure({
        page: await visibleText(page.locator('body')),
        panel: (await page.locator('[role=tabpanel]:visible').allInnerTexts().catch(() => [])).join('\n'),
      });
      if (failure) return failureResult(failure, { status, reached });
      await page.waitForTimeout(1000);
    }
    const refDate = await page.locator('input.refDate').first().inputValue({ timeout: 2000 }).catch(() => null);
    if (refDate && refDate !== date.label) return unknown(`La lista de trenes corresponde al ${refDate}, no al ${date.label}`);
    const summary = summarize(await list.allInnerTexts());
    if (!summary) return unknown('La lista de trenes no apareció en 45 segundos');
    return { reached, ok: true, blocked: false, detail: resultsDetail(summary) };
  } catch (error) {
    if (page.isClosed()) return unknown(`Se cerró la página en el paso «${step}»`);
    if (await blocked(page)) return { reached, ok: false, blocked: true, detail: `Sala de espera o captcha en el paso «${step}»` };
    const timeout = error?.name === 'TimeoutError';
    return unknown(`No se completó el paso «${step}»${timeout ? ': tiempo de espera agotado' : ''}`);
  }
}

async function pickStation(page, input, typed, label) {
  const field = page.locator(`rf-search input${input}`);
  await field.click({ timeout: 20000 });
  await field.fill('');
  await field.pressSequentially(typed, { delay: 60 });
  await page.locator('rf-search [role=option]', { hasText: new RegExp(`^\\s*${label.replace(/[()]/g, '\\$&')}\\s*$`) })
    .first().click({ timeout: 10000 });
  if (!await until(async () => await field.inputValue() === label, 5000)) throw new Error(`station ${label} not set`);
}

// The picker shows two months; data-current-month is zero-based.
async function pickDate(page, { year, month, day }) {
  await page.locator('#departureDate').click({ timeout: 10000 });
  const dialog = page.locator('rf-date-picker-dialog');
  await dialog.locator('rf-calendar').first().waitFor({ timeout: 10000 });
  const cell = dialog.locator(`[role=option][data-current-year="${year}"][data-current-month="${month - 1}"][data-day="${day}"]:not([data-is-disabled="true"])`);
  for (let tries = 0; tries < 3 && !await cell.count(); tries++) {
    await dialog.locator('button[aria-label="Cargar mes siguiente"]:visible').last().click({ timeout: 5000 });
    await cell.waitFor({ timeout: 3000 }).catch(() => {});
  }
  await cell.click({ timeout: 10000 });
  await dialog.locator('button', { hasText: /^\s*Seleccionar\s*$/ }).click({ timeout: 10000 });
  await dialog.locator('rf-calendar').first().waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
}
