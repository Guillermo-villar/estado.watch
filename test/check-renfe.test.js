import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkSample } from '../cloud-browser.js';
import {
  failureResult, renfeFailure, resultsDetail, summarize, travelDate, wallPage,
} from '../checks/renfe-busqueda.js';

// Visible text of venta.renfe.com's results page on 27 Nov 2026 (header menu trimmed).
const healthy = `Selecciona tu viaje

Introduce tus datos

Personaliza tu viaje

Compra

Confirmación de compra
×
Debido a las Limitaciones Temporales de Velocidad aplicadas por el gestor de infraestructuras (Adif) pueden producirse retrasos ajenos a Renfe. Los billetes adquiridos desde el 31/01/2026 no serán indemnizables cuando el retraso derive de estas limitaciones. Disculpen las molestias.
Viaje de Ida
radio_button_checked
Origen: Madrid (Todas)
location_on
Destino: Barcelona (Todas)
<
>


Mar
01
32€
Mié
02
32€
Jue
03
32€
Vie
04
32€
Sáb
05
32€
Dom
06
32€
Lun
07
25€
Mañana (desde las 5:00h.)
Mediodía (desde las 12:00h.)
Tarde (desde las 18:00h.)
tuneFiltrar
06:27 h
3 horas 23 minutos
09:50 h
Precio más bajo
Precio desde
31,15 €
    Plaza H disponible  Cero emisiones
06:57 h
3 horas 2 minutos
09:59 h
Más rápido
Precio desde
36,75 €
    Plaza H disponible  Cero emisiones
07:27 h
3 horas 44 minutos
11:11 h
Precio desde
49,80 €
    Plaza H disponible  Cero emisiones
07:57 h
3 horas 2 minutos
10:59 h
Precio desde
44,05 €
    Plaza H disponible  Cero emisiones
08:57 h
3 horas 9 minutos
12:06 h
Precio desde
44,05 €
    Plaza H disponible  Cero emisiones
09:27 h
3 horas 37 minutos
13:04 h
Precio desde
62,25 €
    Plaza H disponible  Cero emisiones
10:27 h
3 horas 17 minutos
13:44 h
Precio desde
62,25 €
    Plaza H disponible  Cero emisiones
11:27 h
3 horas 44 minutos
15:11 h
Precio desde
49,80 €
    Cero emisiones
12:27 h
3 horas 42 minutos
16:09 h
Precio desde
44,70 €
    Plaza H disponible  Cero emisiones
12:50 h
3 horas 29 minutos
16:19 h
Precio desde
74,70 €
    Plaza H disponible
13:22 h
3 horas 2 minutos
16:24 h
Precio desde
44,05 €
    Plaza H disponible  Cero emisiones
13:57 h
3 horas 2 minutos
16:59 h
Precio desde
36,75 €
    Plaza H disponible  Cero emisiones
14:27 h
3 horas 22 minutos
17:49 h
Precio desde
99,60 €
    Plaza H disponible  Cero emisiones
14:57 h
3 horas 2 minutos
17:59 h
Precio desde
44,05 €
    Plaza H disponible  Cero emisiones
15:27 h
3 horas 47 minutos
19:14 h
Precio desde
124,50 €
    Plaza H disponible  Cero emisiones
15:57 h
3 horas 2 minutos
18:59 h
Precio desde
70,35 €
    Plaza H disponible  Cero emisiones
16:27 h
3 horas 17 minutos
19:44 h
Precio desde
99,60 €
    Plaza H disponible  Cero emisiones
16:57 h
3 horas 2 minutos
19:59 h
Precio desde
58,75 €
    Plaza H disponible  Cero emisiones
17:27 h
3 horas 44 minutos
21:11 h
Precio desde
62,25 €
    Plaza H disponible  Cero emisiones
17:57 h
3 horas 2 minutos
20:59 h
Precio desde
73,45 €
    Plaza H disponible  Cero emisiones
18:27 h
3 horas 22 minutos
21:49 h
Precio desde
99,60 €
    Plaza H disponible  Cero emisiones
18:57 h
3 horas 2 minutos
21:59 h
Precio desde
58,75 €
    Plaza H disponible  Cero emisiones
19:34 h
3 horas 46 minutos
23:20 h
Precio desde
49,80 €
    Plaza H disponible  Cero emisiones
20:30 h
3 horas 17 minutos
23:47 h
Precio desde
49,80 €
    Plaza H disponible  Cero emisiones
Viaje de Ida
Viernes 04 diciembre
radio_button_checked Madrid (Todas)
location_on Barcelona (Todas)

No se ha seleccionado el tren

Total
0 €
Información legal
Política de Privacidad y Cookies
Accesibilidad web
© Renfe - Todos los derechos reservados`;
// What venta showed when the train-list request was aborted: its DWR error modal.
const modal = "Accesibilidad web\n© Renfe - Todos los derechos reservados\nSe han encontrado los siguientes errores:\n×\nEmpty reply from the server";

test('fecha de viaje: hoy en Madrid más siete días', () => {
  assert.deepEqual(travelDate(Date.parse('2026-11-27T10:00:00Z')),
    { day: 4, month: 12, year: 2026, label: '04/12/2026', iso: '2026-12-04' });
  // 00:30 in Madrid is still the previous day in UTC.
  assert.equal(travelDate(Date.parse('2026-11-26T23:30:00Z')).iso, '2026-12-04');
  // The DST switch night and the year boundary.
  assert.equal(travelDate(Date.parse('2026-03-28T23:30:00Z')).iso, '2026-04-05');
  assert.deepEqual(travelDate(Date.parse('2026-12-28T12:00:00Z')),
    { day: 4, month: 1, year: 2027, label: '04/01/2027', iso: '2027-01-04' });
});

test('resumen de la lista de trenes', () => {
  const rows = [
    '06:27 h\n3 horas 23 minutos\n09:50 h\nPrecio más bajo\nPrecio desde\n31,15 €',
    '07:10 h 3 horas 09:59 h Completo',
    '12:50 h 3 horas 29 minutos 16:19 h Precio desde 1.074,70 €',
    '13:22 h 3 horas 2 minutos 16:24 h Precio desde 29,90 €',
    'Mañana (desde las 5:00h.)',
  ];
  const summary = summarize(rows);
  assert.deepEqual(summary, { count: 4, first: '06:27', lowest: '29,90 €' });
  assert.equal(resultsDetail(summary), '4 trenes; el primero sale a las 06:27, desde 29,90 €');
  assert.equal(resultsDetail({ count: 1, first: '6:05', lowest: '9,00 €' }), '1 tren; el primero sale a las 6:05, desde 9,00 €');
  assert.equal(summarize(['07:10 h Completo']), null);
  assert.equal(summarize([]), null);
});

test('la página sana no contiene texto de fallo ni de bloqueo', () => {
  assert.equal(renfeFailure({ page: healthy, panel: healthy }), null);
  assert.equal(wallPage({ url: 'https://venta.renfe.com/vol/buscarTrenEnlaces.do?c=_C5v0', text: healthy }), false);
  assert.equal(summarize(healthy.split(/\n(?=\d{2}:\d{2} h\n\d+ horas)/)).count, 24);
});

test('textos de fallo de Renfe', () => {
  assert.equal(renfeFailure({ page: modal }), 'Se han encontrado los siguientes errores: Empty reply from the server');
  const empty = 'Lo sentimos, no hay trenes disponibles para la fecha seleccionada.\nVolver';
  assert.equal(renfeFailure({ panel: empty }), 'no hay trenes disponibles para la fecha seleccionada');
  assert.equal(renfeFailure({ panel: 'Servicio no disponible temporalmente' }), 'Servicio no disponible temporalmente');
  // Outside the results panel a notice is just a notice, e.g. a strike banner.
  assert.equal(renfeFailure({ page: `Huelga: servicio no disponible en algunas líneas\n${empty}` }), null);
  // A bare "error" or an unseen wording is not evidence.
  assert.equal(renfeFailure({ panel: 'Error' }), null);
  assert.equal(renfeFailure({ panel: 'Estamos buscando tu viaje' }), null);
});

test('el modal de transporte solo cuenta como caída si el servidor respondió con error', () => {
  const quote = renfeFailure({ page: modal });
  const network = failureResult(quote);
  assert.equal(network.evidence, undefined);
  assert.equal(checkSample(network).state, 'unknown');
  assert.match(checkSample(network).detail, /Empty reply from the server/);
  const server = failureResult(quote, { status: 503 });
  assert.equal(checkSample(server).state, 'down');
  assert.match(checkSample(server).detail, /HTTP 503/);
  const app = failureResult('Se han encontrado los siguientes errores: G001 Servicio no disponible');
  assert.equal(checkSample(app).state, 'down');
});

test('salas de espera y captchas', () => {
  assert.equal(wallPage({ url: 'https://renfe.queue-it.net/?c=renfe&e=venta' }), true);
  assert.equal(wallPage({ text: 'Estás en la cola. Tiempo estimado: 5 minutos' }), true);
  assert.equal(wallPage({ text: 'Access Denied\nReference #18.abc' }), true);
  assert.equal(wallPage({ text: 'Selecciona tu viaje' }), false);
});

for (const [label, result, state, detail] of [
  ['lista con trenes', { reached: true, ok: true, blocked: false, detail: '24 trenes; el primero sale a las 06:27, desde 31,15 €' }, 'up', /^24 trenes/],
  ['bloqueo aunque diga ok', { reached: true, ok: true, blocked: true, detail: 'cola' }, 'unknown', /^Bloqueo o captcha/],
  ['no cargó la web', { reached: false, ok: false, blocked: false, detail: 'No se completó el paso «abrir renfe.com»' }, 'unknown', /abrir renfe/],
  ['selector roto sin evidencia', { reached: true, ok: false, blocked: false, detail: 'La lista de trenes no apareció en 45 segundos' }, 'unknown', /no apareció/],
  ['evidencia vacía', { reached: true, ok: false, blocked: false, evidence: '  ', detail: 'x' }, 'unknown', /x/],
  ['error explícito de Renfe', { reached: true, ok: false, blocked: false, evidence: 'no hay trenes', detail: 'Renfe muestra «no hay trenes»' }, 'down', /no hay trenes/],
  ['resultado inválido', { reached: 'sí', ok: true, blocked: false }, 'unknown', /resultado válido/],
  ['sin resultado', undefined, 'unknown', /resultado válido/],
]) {
  test(`estado: ${label}`, () => {
    const sample = checkSample(result, { at: '2026-11-27T10:00:00.000Z', ms: 1234 });
    assert.equal(sample.state, state);
    assert.match(sample.detail, detail);
    assert.equal(sample.ms, 1234);
  });
}

// playwright-core is Node-only; the Worker drives the browser with @cloudflare/playwright.
test('el Worker no importa playwright-core', () => {
  const seen = new Set();
  const visit = (url) => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const source = readFileSync(url, 'utf8');
    assert.doesNotMatch(source, /['"]playwright-core['"]/, url.pathname);
    for (const [, path] of source.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s*['"](\.[^'"]+\.js)['"]/gm)) visit(new URL(path, url));
  };
  visit(new URL('../cloudflare/worker.js', import.meta.url));
  assert.ok(seen.size > 2);
});
