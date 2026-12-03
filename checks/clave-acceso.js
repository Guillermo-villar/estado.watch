// Cl@ve login handoff from Mi Carpeta Ciudadana: role chooser -> identity broker
// (auth-api.redsara.es) -> pasarela.clave.gob.es. Stops at the list of login methods:
// it never picks one, so no login attempt is opened and no identity is entered.
import { recorrido } from './recorrido.js';

export const startUrl = 'https://carpetaciudadana.gob.es/carpeta/mcc/carpeta-empresa';
const hosts = ['carpetaciudadana.gob.es', 'auth-api.redsara.es', 'pasarela.clave.gob.es'];

// Buttons carry a title line and a description; the first line names the method.
export function methodNames(texts) {
  return texts.map((text) => text.trim().split('\n')[0].replace(/\s+/g, ' ').trim()).filter(Boolean);
}

export function claveDetail(names) {
  return `La pasarela de Cl@ve ofrece ${names.length} métodos de identificación: ${names.join(', ')}`;
}

export default function claveAcceso(page) {
  return recorrido(page, hosts, async (at) => {
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.getByText('Elige tu rol').waitFor({ timeout: 30000 });
    at.reached = true;

    at.step = 'elegir el acceso como ciudadano';
    await page.getByRole('button', { name: /^\s*Ciudadano/ }).first().click({ timeout: 15000 });
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: /^\s*Acceder\s*$/ }).last().click({ timeout: 15000 });

    at.step = 'pasar de Carpeta Ciudadana a la pasarela de Cl@ve';
    await page.waitForURL(/pasarela\.clave\.gob\.es/, { timeout: 40000 });

    at.step = 'mostrar los métodos de identificación';
    const methods = page.locator('button.idp-button');
    await methods.first().waitFor({ timeout: 20000 });
    const names = methodNames(await methods.allInnerTexts());
    if (names.length < 3) return { unknown: `La pasarela de Cl@ve solo mostró ${names.length} métodos de identificación` };
    return claveDetail(names);
  });
}
