const TODAY_LEAD_MS = 5 * 60_000;

/** The one-click times to schedule an email, the same ones as in Bulwark's editor. */
export function scheduleTimes(now = new Date()) {
  const at = (days, hour) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour);
  const toMonday = (8 - now.getDay()) % 7 || 7;
  return [
    ...[{ key: 'thisMorning', date: at(0, 8) }, { key: 'thisAfternoon', date: at(0, 13) }].filter(({ date }) => date - now >= TODAY_LEAD_MS),
    { key: 'tomorrowMorning', date: at(1, 8) },
    { key: 'tomorrowAfternoon', date: at(1, 13) },
    ...(toMonday > 1 ? [{ key: 'mondayMorning', date: at(toMonday, 8) }] : []),
  ];
}
