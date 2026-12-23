export function isoLocal(date: Date, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'shortOffset',
  }).formatToParts(date);

  const p: Record<string, string> = {};
  for (const part of parts) {
    p[part.type] = part.value;
  }

  const tzOffset = p.timeZoneName?.replace('GMT', '') ?? '';
  let offset = '';
  if (tzOffset === '') {
    offset = '+00:00';
  } else {
    const match = tzOffset.match(/^([+-])(\d+)(?::(\d+))?$/);
    if (match) {
      const [, sign, hhStr, mmStr = '00'] = match;
      offset = `${sign}${(hhStr || '').padStart(2, '0')}:${(mmStr).padStart(2, '0')}`;
    }
  }

  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${offset}`;
}
