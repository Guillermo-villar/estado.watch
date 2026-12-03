// Appointment system of the Ministry of Justice's territorial office in Barcelona, for the
// criminal-record certificate (antecedentes penales): checks that the walk reaches the
// calendar and that its back end answers. Whether any day is free is not its business. It
// only chooses options and ticks "I have the documents": it never clicks a day or a time,
// never reaches the identity form and holds no appointment.
import { recorrido } from './recorrido.js';

export const startUrl = 'https://cita-previa.mjusticia.gob.es/citaprevia/#!/es/home?uuid=020a-389cc-ea4d-fe060';
const office = 'TERRITORIAL BARCELONA';
const procedure = 'Certificado de Antecedentes Penales';

export const detail = 'La cita previa de Justicia llega hasta el calendario de la Gerencia de Barcelona (antecedentes penales)';

export default function justiciaGerenciaCita(page) {
  return recorrido(page, ['cita-previa.mjusticia.gob.es'], async (at) => {
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const start = page.getByText('Solicitud de cita').first();
    await start.waitFor({ timeout: 30000 });
    at.reached = true;

    at.step = 'elegir la gerencia';
    await start.click({ timeout: 15000 });
    await page.locator('#center option', { hasText: office }).waitFor({ state: 'attached', timeout: 20000 });
    await page.locator('#center').selectOption({ label: office }, { timeout: 15000 });

    at.step = 'elegir el trámite';
    await page.locator('#service option', { hasText: procedure }).first().waitFor({ state: 'attached', timeout: 20000 });
    await page.locator('#service').selectOption({ label: procedure }, { timeout: 15000 });
    await page.locator('input[type=checkbox]:visible').first().check({ timeout: 15000 });

    at.step = 'cargar el calendario de citas';
    const calendar = page.waitForResponse((response) => /\/disponible\/centro\/\d+\/servicio\/\d+\/calendario/.test(response.url()), { timeout: 30000 });
    await page.locator('button:visible', { hasText: 'Siguiente' }).first().click({ timeout: 15000 });
    const answer = await calendar;
    if (!answer.ok()) return { unknown: `El calendario de citas de Justicia respondió HTTP ${answer.status()}` };
    const reply = await answer.json().catch(() => null);
    if (!Array.isArray(reply?.dias)) return { unknown: 'El calendario de citas de Justicia no devolvió sus días' };
    return detail;
  });
}
