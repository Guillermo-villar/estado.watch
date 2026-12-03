// Mark the Madrid calendar days touched by a confirmed continuous outage.
export const threeHours = 3 * 60 * 60 * 1000;
const dateKey = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit'
});

export function longOutageDays(intervals) {
  const days = new Set();
  for (const {start, end} of intervals) {
    if (end - start <= threeHours) continue;
    const last = dateKey.format(end);
    const day = new Date(dateKey.format(start) + 'T12:00:00Z');
    while (day.toISOString().slice(0, 10) <= last) {
      days.add(day.toISOString().slice(0, 10));
      day.setUTCDate(day.getUTCDate() + 1);
    }
  }
  return [...days];
}

// Extend a run only when the immediately preceding scheduled check failed.
export const recordOutage = `INSERT INTO outages(id,url,start,end)
  VALUES(?1,?2,COALESCE((SELECT start FROM outages WHERE id=?1 AND url=?2
    AND end IN (?3-300000,?3) ORDER BY start LIMIT 1),?3),?3)
  ON CONFLICT(id,url,start) DO UPDATE SET end=MAX(outages.end,excluded.end)`;

// Browser checks key outages on the run's start tick; ?4 is their interval plus one tick.
export const recordBrowserOutage = `INSERT INTO outages(id,url,start,end)
  VALUES(?1,?2,COALESCE((SELECT start FROM outages WHERE id=?1 AND url=?2
    AND end BETWEEN ?3-?4 AND ?3 ORDER BY start LIMIT 1),?3),?3)
  ON CONFLICT(id,url,start) DO UPDATE SET end=MAX(outages.end,excluded.end)`;

export function sampleOutages(samples, gap = 340000) {
  const intervals = [];
  let run;
  for (const sample of samples) {
    if (sample.state !== 'down') {
      run = undefined;
      continue;
    }
    const at = Date.parse(sample.at);
    // The local scheduler waits five minutes after a round. A round can last up to
    // 35s: a 15s attempt, a 5s pause and a 15s retry.
    if (!run || at - run.end > gap) {
      run = {start: at, end: at};
      intervals.push(run);
    }
    run.end = at;
  }
  return intervals;
}
