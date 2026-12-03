// Shared pieces of the real-browser checks on Browser Use Cloud (API v4).
// Runtime-agnostic: no node: imports.
export const api = 'https://api.browser-use.com/api/v4';
const madridDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit'
});

// Minutes between browser rounds: at least 30, rounded up to the five-minute tick both
// runtimes schedule on, so the cadence reported by the API is the one that runs.
export function intervalMinutes(value) {
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes >= 30 ? Math.ceil(minutes / 5) * 5 : 60;
}

// Madrid's today plus seven days as dd/mm/yyyy. Calendar arithmetic on the Madrid date
// avoids a DST off-by-one at night.
export function weekAhead(now = Date.now()) {
  const day = new Date(madridDay.format(now) + 'T12:00:00Z');
  day.setUTCDate(day.getUTCDate() + 7);
  const [y, m, d] = day.toISOString().slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function apiError(status) {
  if (status === 402) return 'Sin saldo en Browser Use';
  if (status === 401 || status === 403) return 'Browser Use rechazó la clave';
  if (status === 422) return 'Browser Use rechazó la petición (HTTP 422)';
  if (status === 429) return 'Límite de sesiones de Browser Use';
  return status ? `Browser Use no respondió (HTTP ${status})` : 'Browser Use no respondió';
}
