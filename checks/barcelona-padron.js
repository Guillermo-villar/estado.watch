// Ajuntament de Barcelona appointment form for its citizen offices (OAC), padró: alta o canvi
// de domicili, in person: checks that the walk reaches the office list and that its back end
// answers. Whether any office has a free day is not its business. It only chooses options:
// it never clicks a day, never reaches the personal data step and holds no appointment.
import { recorrido } from './recorrido.js';

export const startUrl = 'https://seuelectronica.ajuntament.barcelona.cat/oficinavirtual/form/diac-cites/ca/citizen/sol/new/2393';
const theme = "OAC: ATENCIÓ PRESENCIAL A L'OFICINA";
const subtheme = 'PADRÓ: ALTA/CANVI DOMICILI';

export const detail = "La cita previa del Ajuntament de Barcelona llega hasta la consulta de oficinas para el padrón";

export default function barcelonaPadron(page) {
  return recorrido(page, ['seuelectronica.ajuntament.barcelona.cat', 'api.bcn.cat'], async (at) => {
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.locator('#solicitud').waitFor({ state: 'attached', timeout: 45000 });
    at.reached = true;

    at.step = 'elegir pedir una cita';
    await page.getByRole('button', { name: /Rebutjar les cookies/ }).first().click({ timeout: 3000 }).catch(() => {});
    await page.locator('#solicitud').check({ timeout: 15000 });
    await page.locator('input.btn-next').click({ timeout: 15000 });

    at.step = 'elegir la atención presencial de padrón';
    const themes = page.locator('select[name=tematicas]');
    await themes.locator('option', { hasText: 'PRESENCIAL' }).waitFor({ state: 'attached', timeout: 30000 });
    await themes.selectOption({ label: theme });
    const subthemes = page.locator('#subtematicas');
    await subthemes.locator('option', { hasText: subtheme }).waitFor({ state: 'attached', timeout: 30000 });
    await subthemes.selectOption({ label: subtheme });

    at.step = 'consultar las oficinas';
    const offices = page.waitForResponse((response) => /\/subthemedetail\?/.test(response.url()) && response.status() === 200, { timeout: 30000 });
    await page.locator('input.btn-next').click({ timeout: 15000 });
    const reply = await (await offices).json().catch(() => null);
    if (!reply?.getMeetingSubthemeDetailResponseDTO || reply.funcError) return { unknown: "La cita previa de Barcelona no devolvió la lista de oficinas" };
    return detail;
  });
}
