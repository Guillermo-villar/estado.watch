// DGT appointment system for driver procedures at the Madrid provincial office: checks that
// the walk reaches the calendar. Whether any day is free is not its business. It only
// chooses options: it never clicks a day, never reaches the identity form and holds no
// appointment.
import { recorrido } from './recorrido.js';

export const startUrl = 'https://sedeclave.dgt.gob.es/WEB_CITE_CONSULTA/paginas/inicio.faces';
const office = 'Jefatura Provincial de Tráfico de Madrid';
const area = 'Conductores';
const month = /\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre) (\d{4})\b/i;

export const detail = 'La cita previa de la DGT llega hasta el calendario de la Jefatura de Madrid (conductores)';

export default function dgtCita(page) {
  return recorrido(page, ['sedeclave.dgt.gob.es'], async (at) => {
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const centre = page.locator('select[id^="formselectorCentro"]').first();
    await centre.waitFor({ timeout: 30000 });
    at.reached = true;

    at.step = 'elegir la oficina';
    await page.getByRole('button', { name: 'Aceptar' }).first().click({ timeout: 3000 }).catch(() => {});
    await centre.selectOption({ label: office }, { timeout: 15000 });

    at.step = 'elegir el área de conductores';
    const areas = page.locator('select[id="formselectorCentro:idAreaSelector"]');
    await areas.locator('option', { hasText: area }).waitFor({ state: 'attached', timeout: 20000 });
    await areas.selectOption({ label: area }, { timeout: 15000 });
    await page.getByRole('button', { name: 'Continuar' }).click({ timeout: 20000 });

    at.step = 'abrir el catálogo de trámites';
    await page.waitForURL(/catalogo\.faces/, { timeout: 30000 });
    await page.locator('a[title="Presencial"]:visible').first().click({ timeout: 20000 });

    at.step = 'cargar el calendario de citas';
    await page.getByText('Selecciona fecha y hora para tu cita').waitFor({ timeout: 30000 });
    // The month, or the notice that replaces it when no appointments are left, loads a moment
    // later. Either one means the system answered.
    const answered = (text) => month.test(text) || /sin capacidad de citación/i.test(text);
    let text = '';
    for (let tries = 0; tries < 10 && !answered(text); tries += 1) {
      if (tries) await page.waitForTimeout(1500);
      text = await page.locator('body').innerText({ timeout: 10000 });
    }
    if (!answered(text)) return { unknown: 'El calendario de citas de la DGT no mostró ningún mes' };
    return detail;
  });
}
