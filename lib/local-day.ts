type LocalDateParts = { year: number; month: number; day: number };

function partsAt(date: Date, timeZone: string): LocalDateParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: value('year'), month: value('month'), day: value('day') };
}

function localDateTimeToUtc(parts: LocalDateParts, timeZone: string): Date {
  const targetAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day);
  let guess = targetAsUtc;

  // Resolve the local midnight offset. Iterate so DST transitions are handled.
  for (let index = 0; index < 3; index += 1) {
    const rendered = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(guess));
    const get = (type: string) => Number(rendered.find((part) => part.type === type)?.value);
    const renderedAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    guess += targetAsUtc - renderedAsUtc;
  }

  return new Date(guess);
}

export function getLocalDayBounds(now: Date, timeZone: string) {
  const current = partsAt(now, timeZone);
  const nextDate = new Date(Date.UTC(current.year, current.month - 1, current.day + 1));
  const next = { year: nextDate.getUTCFullYear(), month: nextDate.getUTCMonth() + 1, day: nextDate.getUTCDate() };
  return {
    start: localDateTimeToUtc(current, timeZone).toISOString(),
    end: localDateTimeToUtc(next, timeZone).toISOString(),
  };
}

export function getLocalDateBounds(date: string, timeZone: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date must use YYYY-MM-DD format.');
  const [year, month, day] = date.split('-').map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) throw new Error('Date is not a valid calendar date.');
  const nextDate = new Date(Date.UTC(year, month - 1, day + 1));
  const next = { year: nextDate.getUTCFullYear(), month: nextDate.getUTCMonth() + 1, day: nextDate.getUTCDate() };
  return {
    start: localDateTimeToUtc({ year, month, day }, timeZone).toISOString(),
    end: localDateTimeToUtc(next, timeZone).toISOString(),
  };
}

export function normalizeTimeZone(value: unknown): string {
  if (typeof value !== 'string') return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    return 'UTC';
  }
}
