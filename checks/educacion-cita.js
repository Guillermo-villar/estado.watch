// Appointment system of the Ministry of Education's registry office (calle de los Madrazo,
// Madrid): checks that the walk reaches the calendar and that its back end answers. Whether
// any day is free is not its business. It only chooses the office and the service: it never
// clicks a day, never reaches the contact form and holds no appointment.
import { recorrido } from './recorrido.js';

export const startUrl = 'https://citaprevia.educacion.gob.es/qmaticwebbooking/#/';
const office = 'MEFPD Madrid';
const service = /^REGISTRO\b/;

export const detail = 'La cita previa de Educación llega hasta el calendario del registro de Madrid';

export default function educacionCita(page) {
  return recorrido(page, ['citaprevia.educacion.gob.es'], async (at) => {
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const branch = page.getByText(office).first();
    await branch.waitFor({ timeout: 30000 });
    at.reached = true;

    at.step = 'elegir la oficina';
    await branch.click({ timeout: 15000 });

    at.step = 'elegir el servicio de registro';
    const option = page.getByText(service).first();
    await option.waitFor({ timeout: 20000 });
    const dates = page.waitForResponse((response) => /\/rest\/schedule\/branches\/[^/]+\/dates/.test(response.url()), { timeout: 30000 });
    await option.click({ timeout: 15000 });

    at.step = 'cargar el calendario de citas';
    const answer = await dates;
    if (!answer.ok()) return { unknown: `El calendario de citas de Educación respondió HTTP ${answer.status()}` };
    if (!Array.isArray(await answer.json().catch(() => null))) return { unknown: 'El calendario de citas de Educación no devolvió sus días' };
    await page.locator('.v-date-picker-table').first().waitFor({ timeout: 20000 });
    return detail;
  });
}
