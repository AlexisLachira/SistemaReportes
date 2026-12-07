export function limaDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  return ['year', 'month', 'day'].map(k => parts.find(p => p.type === k).value).join('-');
}

const DAY = 86400000;

export const indicators = {
  'Temperatura bajo carga': {
    label: 'Temperatura del procesador bajo carga',
    unit: '°C',
    min: -50,
    max: 150,
    integerOnly: false
  },
  'Desgaste SSD': {
    label: 'Porcentaje de desgaste de discos SSD',
    unit: '%',
    min: 0,
    max: 100,
    integerOnly: false
  },
  'Sectores pendientes HDD': {
    label: 'Cantidad de sectores pendientes en discos HDD',
    unit: 'sectores',
    min: 0,
    max: 1000000,
    integerOnly: true
  }
};

export function dateNumber(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time / DAY : NaN;
}

const normalize = v => String(v ?? '').trim().toLowerCase();

export function seriesKey(m) {
  return JSON.stringify([m.indicador, normalize(m.componente), normalize(m.protocolo), Number(m.umbral)]);
}

export function validateMeasurement(m, today = limaDate()) {
  const spec = m && Object.hasOwn(indicators, m.indicador) ? indicators[m.indicador] : null;
  const numeric = input => typeof input === 'number' || (typeof input === 'string' && input.trim() !== '');
  if (!spec || typeof m.componente !== 'string' || !m.componente.trim() || typeof m.protocolo !== 'string' || !m.protocolo.trim()) {
    throw new Error('Indique indicador, componente y condiciones comparables de medición.');
  }
  const value = Number(m.valor);
  const threshold = Number(m.umbral);
  if (
    !numeric(m.valor) || !numeric(m.umbral) ||
    !Number.isFinite(value) ||
    !Number.isFinite(threshold) ||
    value < spec.min ||
    value > spec.max ||
    threshold < spec.min ||
    threshold > spec.max
  ) {
    throw new Error('Valor o umbral fuera del rango admitido.');
  }
  if (spec.integerOnly && (!Number.isInteger(value) || !Number.isInteger(threshold))) {
    throw new Error('Los sectores pendientes deben ser números enteros.');
  }
  if (m.unidad != null && String(m.unidad).trim() !== spec.unit) {
    throw new Error(`La unidad de medida para ${m.indicador} debe ser ${spec.unit}.`);
  }
  const day = dateNumber(m.fecha);
  const todayDay = dateNumber(today);
  if (!Number.isFinite(day) || !Number.isFinite(todayDay) || day > todayDay) {
    throw new Error('Ingrese una fecha válida que no sea futura.');
  }
  return {
    indicador: m.indicador,
    componente: m.componente.trim(),
    protocolo: m.protocolo.trim(),
    referenciaTecnica: m.referenciaTecnica ? String(m.referenciaTecnica).trim() : '',
    unidad: spec.unit,
    valor: value,
    umbral: threshold,
    fecha: m.fecha
  };
}

