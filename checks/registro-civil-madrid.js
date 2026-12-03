// Appointment system of the Registro Civil Único de Madrid (hosted by the Comunidad de
// Madrid), births section, newborn registration: checks that the walk reaches the calendar
// step and that its back end answers. Whether any day is free is not its business. It only
// chooses options and presses "Continuar": it never clicks a day, never reaches the personal
// data form and holds no appointment.
import { recorrido } from './recorrido.js';

export const startUrl = 'https://gestiona.comunidad.madrid/ctac_cita/registro';
const registry = 'Registro Civil Único Madrid';
const section = 'Sección Nacimientos';
const service = 'Inscripción de Recién Nacidos';

export const detail = 'La cita previa del Registro Civil Único de Madrid llega hasta el calendario (inscripción de recién nacidos)';

export default function registroCivilMadrid(page) {
  return recorrido(page, ['gestiona.comunidad.madrid'], async (at) => {
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const start = page.getByText('SOLICITAR CITA', { exact: true });
    await start.waitFor({ timeout: 30000 });
    at.reached = true;

    at.step = 'elegir el Registro Civil Único';
    await start.click({ timeout: 15000 });
    await page.locator('#combo1 option', { hasText: registry }).waitFor({ state: 'attached', timeout: 30000 });
    await page.locator('#combo1').selectOption({ label: registry });

    at.step = 'elegir la sección de nacimientos';
    await page.locator('#combo2 option', { hasText: section }).waitFor({ state: 'attached', timeout: 30000 });
    await page.locator('#combo2').selectOption({ label: section });

    at.step = 'cargar el calendario de citas';
    await page.locator('#comboServicios option', { hasText: service }).waitFor({ state: 'attached', timeout: 30000 });
    // The app asks for the free days when the service is chosen or on "Continuar".
    const reply = page.waitForResponse((response) => /\/obtieneDiasDisponibles\?/.test(response.url()) && response.status() === 200, { timeout: 30000 });
    await page.locator('#comboServicios').selectOption({ label: service });
    await page.locator('input[type=button][value=Continuar]:visible').first().click({ timeout: 15000 });
    const answer = await (await reply).json().catch(() => null);
    if (!Array.isArray(answer?.diasDisponibles)) return { unknown: 'La cita previa del Registro Civil no devolvió su calendario' };
    return detail;
  });
}
