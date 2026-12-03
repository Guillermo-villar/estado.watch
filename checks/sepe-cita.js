// SEPE appointment system, first step only: give a public postcode (28010, a Madrid
// district: a location filter, not personal data) and check that the list of procedures
// loads from the back end. It never presses "Continuar" and asks for no appointment.
import { recorrido } from './recorrido.js';

export const startUrl = 'https://citaprevia-sede.sepe.gob.es/citapreviasepe/?origen=sepe&codidioma=es';
const postcode = '28010';

// Option texts of the procedures list, minus the "--- Seleccionar ---" placeholder.
export function procedures(options) {
  return options.map((option) => option.replace(/\s+/g, ' ').trim()).filter((option) => option && !/^-+\s*seleccionar/i.test(option));
}

export function citaDetail(names) {
  return `La cita previa del SEPE ofrece ${names.length} ${names.length === 1 ? 'trámite' : 'trámites'} para el código postal ${postcode}`;
}

export default function sepeCita(page) {
  return recorrido(page, ['citaprevia-sede.sepe.gob.es'], async (at) => {
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.locator('#datosCodigoPostal').waitFor({ state: 'attached', timeout: 20000 });
    at.reached = true;

    at.step = 'indicar el código postal';
    await page.locator('.select2-codigos-postales .select2-selection').first().click({ timeout: 15000 });
    await page.locator('.select2-search__field').last().pressSequentially(postcode, { delay: 150 });
    await page.keyboard.press('Enter');

    at.step = 'cargar la lista de trámites';
    await page.waitForFunction(() => document.querySelector('#comboNivelServicio2')?.options.length > 1, null, { timeout: 25000 });
    const names = procedures(await page.locator('#comboNivelServicio2 option').allTextContents());
    if (!names.length) return { unknown: 'La cita previa del SEPE no listó ningún trámite' };
    return citaDetail(names);
  });
}
