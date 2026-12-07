import { limaDate } from '../maintenance.js';

const dayMs = 86_400_000;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timestampPattern = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

export const presets = {
  today: 'Hoy', week: 'Últimos siete días', recent: 'Últimos treinta días',
  month: 'Mes actual', lastMonth: 'Mes anterior', quarter: 'Trimestre actual',
  year: 'Año actual', all: 'Todo el historial', custom: 'Rango personalizado',
};

function validDay(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function instant(value) {
  const parts = typeof value === 'string' && value.match(timestampPattern);
  return parts && validDay(parts[1]) ? Date.parse(value) : NaN;
}

export function eventDay(value) {
  if (validDay(value)) return value;
  const time = instant(value);
  return Number.isFinite(time) ? limaDate(new Date(time)) : null;
}

const limaTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Lima', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });

export function eventLabel(value) {
  if (validDay(value)) return value;
  const time = instant(value);
  return Number.isFinite(time) ? limaDate(new Date(time)) + ' ' + limaTime.format(time) : null;
}

function shift(day, days) {
  return new Date(Date.parse(day) + days * dayMs).toISOString().slice(0, 10);
}

export function presetRange(preset, today) {
  const month = today.slice(0, 7) + '-01';
  const year = today.slice(0, 4);
  const quarterMonth = 1 + 3 * Math.floor((Number(today.slice(5, 7)) - 1) / 3);
  const lastMonthEnd = shift(month, -1);
  const ranges = {
    today: [today, today], week: [shift(today, -6), today], recent: [shift(today, -29), today],
    month: [month, today], lastMonth: [lastMonthEnd.slice(0, 7) + '-01', lastMonthEnd],
    quarter: [year + '-' + String(quarterMonth).padStart(2, '0') + '-01', today],
    year: [year + '-01-01', today], all: ['', ''],
  };
  const [start, end] = ranges[preset] ?? [month, today];
  return { preset, start, end };
}

export function rangeError(range) {
  if (range.preset === 'all') return '';
  if (!validDay(range.start) || !validDay(range.end)) return 'Selecciona dos fechas válidas.';
  if (range.start > range.end) return 'La fecha inicial debe ser anterior o igual a la fecha final.';
  return '';
}

export const inRange = (day, range) => Boolean(day && (range.preset === 'all' || (day >= range.start && day <= range.end)));

export function previousRange(range) {
  if (rangeError(range) || range.preset === 'all') return null;
  const days = (Date.parse(range.end) - Date.parse(range.start)) / dayMs + 1;
  const end = shift(range.start, -1);
  const start = shift(range.start, -days);
  return validDay(start) && validDay(end) ? { preset: 'custom', start, end } : null;
}

export const periodLabel = range => range.preset === 'all' ? presets.all : range.start + ' al ' + range.end;

export function elapsedHours(start, end) {
  const a = instant(start);
  const b = instant(end);
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? (b - a) / 3_600_000 : null;
}

export function timeSeries(range, events) {
  const valid = events.filter(event => inRange(event.day, range));
  const dates = valid.map(event => event.day).sort();
  const start = range.preset === 'all' ? dates[0] : range.start;
  const end = range.preset === 'all' ? dates.at(-1) : range.end;
  if (!start) return [];
  const days = (Date.parse(end) - Date.parse(start)) / dayMs + 1;
  const step = Math.max(1, Math.ceil(days / 30));
  const keys = [...new Set(events.map(event => event.key))];
  const rows = Array.from({ length: Math.ceil(days / step) }, (_, index) => {
    const from = shift(start, index * step);
    const to = shift(start, Math.min(days, (index + 1) * step) - 1);
    return { name: step > 1 && from !== to ? from + ' al ' + to : from, ...Object.fromEntries(keys.map(key => [key, 0])) };
  });
  for (const event of valid) {
    const index = Math.floor((Date.parse(event.day) - Date.parse(start)) / dayMs / step);
    rows[index][event.key]++;
  }
  return rows;
}
