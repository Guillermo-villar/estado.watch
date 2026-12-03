// Adif's live departures board for Madrid Puerta de Atocha. Read-only: loads the public
// station page and reads the board its script fills in. Adif's firewall rejects plain
// HTTP clients, which is why this needs a browser.
import { recorrido } from './recorrido.js';

export const startUrl = 'https://www.adif.es/w/60000-madrid-pta-de-atocha?tipoBusqueda=proximasSalidas';
const time = /\b([01]\d|2[0-3]):[0-5]\d\b/;

// Rows are the texts of the board's table rows; only rows with a time are departures.
export function departures(rows) {
  return rows.map((row) => row.replace(/\s+/g, ' ').trim()).filter((row) => time.test(row));
}

export function boardDetail(rows) {
  const [first] = rows;
  const hour = first.match(time)[0];
  // After the time come the destination, then operator and train ("RF - AVANT 08322").
  const rest = first.slice(first.indexOf(hour) + hour.length).trim();
  const destination = (rest.match(/^(.*?)\s+[A-Z]{2,4} - /)?.[1] ?? rest).slice(0, 40);
  return `${rows.length} ${rows.length === 1 ? 'salida' : 'salidas'} en el panel de Atocha; la próxima, a las ${hour}${destination ? ` a ${destination}` : ''}`;
}

export default function adifSalidas(page) {
  return recorrido(page, ['www.adif.es'], async (at) => {
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    at.step = 'cargar el panel de salidas';
    await page.getByText(/HORA DE SALIDA/i).first().waitFor({ timeout: 30000 });
    at.reached = true;
    at.step = 'leer las salidas del panel';
    const rows = page.locator('table tbody tr').filter({ hasText: time });
    await rows.first().waitFor({ timeout: 20000 });
    const found = departures(await rows.allInnerTexts());
    if (!found.length) return { unknown: 'El panel de Atocha no listó ninguna salida' };
    return boardDetail(found);
  });
}
