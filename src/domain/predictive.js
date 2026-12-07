import { sameId, limaDate, maintenanceForEquipment } from './maintenance.js';

export { limaDate };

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

export const policy = {
  minSamples: 3,
  windowDays: 90,
  maxAgeDays: 30,
  minR2: 0.5,
  horizonDays: 90,
  alertDays: 30
};

function dateNumber(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time / DAY : NaN;
}

const normalize = v => String(v ?? '').trim().toLowerCase();

export function seriesKey(m) {
  return JSON.stringify([m.indicador, normalize(m.componente), normalize(m.protocolo), Number(m.umbral)]);
}

export function validateMeasurement(m, today = limaDate()) {
  const spec = indicators[m.indicador];
  const value = Number(m.valor);
  const threshold = Number(m.umbral);
  if (!spec || !m.componente?.trim() || !m.protocolo?.trim()) {
    throw new Error('Indique indicador, componente y condiciones comparables de medición.');
  }
  if (
    m.valor == null ||
    m.umbral == null ||
    String(m.valor).trim() === '' ||
    String(m.umbral).trim() === '' ||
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
  if (m.unidad && String(m.unidad).trim() !== spec.unit) {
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

/**
 * Simple least-squares linear regression (y = a + bx) over comparable historical
 * measurements within the analysis window; projection is anchored to the last
 * observed measurement and adjusted for elapsed days since that measurement.
 */
export function assessSeries(measurements, today = limaDate(), config = {}) {
  const cfg = { ...policy, ...config };
  const now = dateNumber(today);
  const valid = measurements
    .flatMap(m => {
      try {
        return [validateMeasurement(m, today)];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.fecha.localeCompare(b.fecha));

  const distinct = [...new Map(valid.map(m => [m.fecha, m])).values()];
  const latest = distinct.at(-1);
  if (!latest) {
    return { status: 'Sin evaluación', count: 0, usedMeasurements: [], days: null, slope: null, intercept: null, r2: null, age: null };
  }

  const age = now - dateNumber(latest.fecha);
  const recent = distinct.filter(m => now - dateNumber(m.fecha) <= cfg.windowDays);
  const baseResult = { latest, count: recent.length, usedMeasurements: recent, days: null, slope: null, intercept: null, r2: null, age };

  if (age > cfg.maxAgeDays) return { ...baseResult, status: 'Medición desactualizada' };
  if (latest.valor >= latest.umbral) return { ...baseResult, status: 'Umbral alcanzado', days: 0 };
  if (recent.length < cfg.minSamples) return { ...baseResult, status: 'Datos insuficientes' };

  const x = recent.map(m => dateNumber(m.fecha) - dateNumber(recent[0].fecha));
  const y = recent.map(m => m.valor);
  const mean = arr => arr.reduce((s, v) => s + v, 0) / arr.length;
  const mx = mean(x);
  const my = mean(y);
  const xx = x.reduce((s, v) => s + (v - mx) ** 2, 0);
  const yy = y.reduce((s, v) => s + (v - my) ** 2, 0);
  const xy = x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0);

  if (xx === 0) return { ...baseResult, status: 'Tendencia no concluyente' };

  const slope = xy / xx;
  const intercept = my - slope * mx;
  const r2 = yy === 0 ? 1 : Math.min(1, (xy ** 2) / (xx * yy));

  // Only increasing positive trends with sufficient fit project toward an upper threshold.
  if (slope <= 0) {
    const status = yy === 0 || r2 >= cfg.minR2 ? 'Sin alerta inmediata' : 'Tendencia no concluyente';
    return { ...baseResult, slope, intercept, r2, days: null, status };
  }

  if (r2 < cfg.minR2) {
    return { ...baseResult, slope, intercept, r2, days: null, status: 'Tendencia no concluyente' };
  }

  const estimateFromLast = (latest.umbral - latest.valor) / slope;
  const withinHorizon = estimateFromLast <= cfg.horizonDays + 1e-9;
  const days = withinHorizon ? Math.max(0, Math.ceil(estimateFromLast - age - 1e-9)) : null;
  const status = days !== null && days <= cfg.alertDays ? 'Intervención recomendada' : 'Sin alerta inmediata';

  return { ...baseResult, slope, intercept, r2, days, status };
}

const priority = [
  'Umbral alcanzado',
  'Intervención recomendada',
  'Medición desactualizada',
  'Datos insuficientes',
  'Tendencia no concluyente',
  'Sin alerta inmediata',
  'Sin evaluación'
];

export function predictiveAssessment(equipment, measurements, today = limaDate(), config = {}) {
  if (equipment.estado === 'Retirado') return { status: 'No aplica (retirado)', series: [] };
  const groups = new Map();
  for (const m of (measurements || []).filter(row => sameId(row.equipoId, equipment.id))) {
    const key = seriesKey(m);
    groups.set(key, [...(groups.get(key) || []), m]);
  }
  const series = [...groups.entries()]
    .map(([key, rows]) => ({ key, ...assessSeries(rows, today, config) }))
    .sort((a, b) => priority.indexOf(a.status) - priority.indexOf(b.status));
  return { status: series[0]?.status || 'Sin evaluación', series };
}

export function canRecordPredictiveMeasurement(equipment, user, maintenances = null, incidents = []) {
  if (!equipment || equipment.estado === 'Retirado' || !user) return false;
  if (user.rol === 'administrador') return true;
  if (user.rol !== 'tecnico' || user.estado === 'Inactivo') return false;
  if (Array.isArray(maintenances)) {
    return maintenances.some(m => maintenanceForEquipment(m, equipment, incidents) && sameId(m.tecnicoId, user.id));
  }
  return true;
}

export function predictiveStatusBadge(status) {
  switch (status) {
    case 'Umbral alcanzado': return 'bg-danger';
    case 'Intervención recomendada': return 'bg-warning text-dark';
    case 'Medición desactualizada': return 'bg-secondary';
    case 'Tendencia no concluyente': return 'bg-info text-dark';
    case 'Sin alerta inmediata': return 'bg-success';
    case 'Datos insuficientes': return 'bg-light text-dark border';
    case 'No aplica (retirado)': return 'bg-dark';
    default: return 'bg-light text-dark border';
  }
}

export function evidenceText(s) {
  const m = s.latest;
  if (!m) return '';
  const unit = indicators[m.indicador]?.unit || m.unidad || '';
  const parts = [
    `${m.indicador} — ${m.componente}`,
    `Protocolo: ${m.protocolo}`,
    ...(m.referenciaTecnica ? [`Referencia técnica: ${m.referenciaTecnica}`] : []),
    `Último valor: ${m.valor} ${unit} (${m.fecha})`,
    `Umbral técnico: ${m.umbral} ${unit}`,
    `Mediciones recientes: ${s.count}`,
    `Intercepto (a): ${s.intercept !== null && s.intercept !== undefined ? s.intercept.toFixed(2) : 'no estimable'}`,
    `Pendiente diaria (b): ${s.slope !== null && s.slope !== undefined ? s.slope.toFixed(3) : 'no estimable'}`,
    `R²: ${s.r2 !== null && s.r2 !== undefined ? s.r2.toFixed(2) : 'no estimable'}`,
    `Días estimados hasta el umbral: ${s.days ?? 'no estimable'}`,
    `Evaluación: ${s.status}`,
    'Estimación orientativa de alcance de umbral; no representa una fecha exacta ni una probabilidad validada de falla.'
  ];
  return parts.join('; ');
}
