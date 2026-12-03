import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkSample } from '../cloud-browser.js';
import { intervalMinutes, weekAhead } from '../browser.js';
import { recorrido, wallText } from '../checks/recorrido.js';
import { claveDetail, methodNames } from '../checks/clave-acceso.js';
import { boardDetail, departures } from '../checks/adif-salidas.js';
import { citaDetail, procedures } from '../checks/sepe-cita.js';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

// Minimal stand-in for a Playwright page: replays responses and serves a body text.
function fakePage({ text = '', responses = [] } = {}) {
  return {
    isClosed: () => false,
    locator: () => ({ innerText: async () => text }),
    on(event, listener) {
      if (event !== 'response') return;
      for (const [status, url, type = 'document'] of responses) {
        listener({ status: () => status, url: () => url, request: () => ({ resourceType: () => type }) });
      }
    },
  };
}
const timeout = () => { throw Object.assign(new Error('waiting'), { name: 'TimeoutError' }); };
const state = async (page, hosts, run) => checkSample(await recorrido(page, hosts, run));

test('un recorrido completo cuenta como disponible con su detalle', async () => {
  const sample = await state(fakePage(), ['a.es'], async () => 'Todo cargó');
  assert.deepEqual([sample.state, sample.detail], ['up', 'Todo cargó']);
});

test('un paso que no aparece a tiempo queda sin confirmar', async () => {
  const sample = await state(fakePage(), ['a.es'], async (at) => { at.reached = true; at.step = 'leer el panel'; timeout(); });
  assert.equal(sample.state, 'unknown');
  assert.match(sample.detail, /«leer el panel»: tiempo de espera agotado/);
});

test('solo un 5xx de la propia web convierte el fallo en caída', async () => {
  const run = async (at) => { at.reached = true; at.step = 'cargar la lista'; timeout(); };
  const own = await state(fakePage({ responses: [[503, 'https://a.es/lista', 'xhr']] }), ['a.es'], run);
  assert.equal(own.state, 'down');
  assert.match(own.detail, /a\.es respondió HTTP 503 en el paso «cargar la lista»/);
  const other = await state(fakePage({ responses: [[503, 'https://cdn.example/x.js', 'xhr']] }), ['a.es'], run);
  assert.equal(other.state, 'unknown');
  const script = await state(fakePage({ responses: [[500, 'https://a.es/x.js', 'script']] }), ['a.es'], run);
  assert.equal(script.state, 'unknown');
});

test('un 5xx no cuenta si el recorrido termina bien', async () => {
  const sample = await state(fakePage({ responses: [[502, 'https://a.es/x', 'fetch']] }), ['a.es'], async () => 'Cargó');
  assert.equal(sample.state, 'up');
});

test('un bloqueo del cortafuegos nunca es una caída', async () => {
  const page = fakePage({ text: 'The requested URL was rejected. Please consult with your administrator.', responses: [[503, 'https://a.es/', 'document']] });
  const sample = await state(page, ['a.es'], async () => timeout());
  assert.equal(sample.state, 'unknown');
  assert.match(sample.detail, /^Bloqueo o captcha/);
  assert.ok(wallText('Estás en la cola virtual'));
  assert.ok(!wallText('Próximas salidas'));
});

test('un resultado extraño queda sin confirmar', async () => {
  const sample = await state(fakePage(), ['a.es'], async (at) => { at.reached = true; return { unknown: 'Solo mostró 1 método' }; });
  assert.deepEqual([sample.state, sample.detail], ['unknown', 'Solo mostró 1 método']);
});

test('Cl@ve: nombra los métodos de la pasarela', () => {
  const names = methodNames(['Acceso Cl@ve Móvil\nUsa la app', ' Acceso DNIe / Certificado electrónico \n', '']);
  assert.deepEqual(names, ['Acceso Cl@ve Móvil', 'Acceso DNIe / Certificado electrónico']);
  assert.equal(claveDetail(names), 'La pasarela de Cl@ve ofrece 2 métodos de identificación: Acceso Cl@ve Móvil, Acceso DNIe / Certificado electrónico');
});

test('Adif: cuenta solo las filas con hora', () => {
  const rows = departures(['HORA DE SALIDA\tDESTINO', '12:15\n Toledo\tRF - AVANT 08322', '12:30 Barcelona Sants IL - IRYO 06011 7', 'Sin información']);
  assert.equal(rows.length, 2);
  assert.equal(boardDetail(rows), '2 salidas en el panel de Atocha; la próxima, a las 12:15 a Toledo');
});

test('SEPE: descarta la opción vacía de la lista de trámites', () => {
  const names = procedures(['--- Seleccionar ---', ' Declaración anual de Rentas o prórroga ', '']);
  assert.deepEqual(names, ['Declaración anual de Rentas o prórroga']);
  assert.equal(citaDetail(names), 'La cita previa del SEPE ofrece 1 trámite para el código postal 28010');
});

test('cada guion del catálogo exporta su recorrido', async () => {
  for (const service of JSON.parse(read('services.json'))) {
    if (service.kind !== 'browser') continue;
    const module = await import(`../checks/${service.check}.js`);
    assert.equal(typeof module.default, 'function', service.check);
  }
});

test('el Worker registra todos los guiones del catálogo', () => {
  const worker = read('cloudflare/worker.js');
  for (const service of JSON.parse(read('services.json'))) {
    if (service.kind !== 'browser') continue;
    assert.ok(worker.includes(`'${service.check}':`), service.check);
    assert.ok(worker.includes(`checks/${service.check}.js`), service.check);
  }
});

test('la cadencia del navegador se ajusta a la ronda de cinco minutos', () => {
  assert.equal(intervalMinutes(undefined), 60);
  assert.equal(intervalMinutes('10'), 60);
  assert.equal(intervalMinutes('30'), 30);
  assert.equal(intervalMinutes('33'), 35);
});

test('la fecha de viaje es la de Madrid más siete días', () => {
  assert.equal(weekAhead(Date.parse('2026-12-28T23:30:00Z')), '05/01/2027');
});
