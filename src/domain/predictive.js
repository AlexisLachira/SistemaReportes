import { sameId } from './maintenance.js';

const DAY = 86400000;
export const indicators = {
  'Temperatura bajo carga': { unit: '°C', min: -50, max: 150 },
  'Desgaste SSD': { unit: '%', min: 0, max: 100 },
  'Sectores pendientes HDD': { unit: 'sectores', min: 0, max: 1000000 }
};
export const policy = { minSamples: 3, windowDays: 90, maxAgeDays: 30, alertDays: 30, minR2: 0.5 };
export function limaDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  return ['year', 'month', 'day'].map(k => parts.find(p => p.type === k).value).join('-');
}
function dateNumber(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time / DAY : NaN;
}
const normalize = v => String(v ?? '').trim().toLowerCase();
export function seriesKey(m) {
  return JSON.stringify([m.indicador, normalize(m.componente), normalize(m.protocolo), Number(m.umbral)]);
}
export function validateMeasurement(m, today = limaDate()) {
  const spec = indicators[m.indicador];
  const value = Number(m.valor), threshold = Number(m.umbral);
  if (!spec || !m.componente?.trim() || !m.protocolo?.trim()) throw new Error('Indique indicador, componente y condiciones comparables de medición.');
  if (m.valor == null || m.umbral == null || String(m.valor).trim() === '' || String(m.umbral).trim() === '' || !Number.isFinite(value) || !Number.isFinite(threshold) || value < spec.min || value > spec.max || threshold < spec.min || threshold > spec.max) throw new Error('Valor o umbral fuera del rango admitido.');
  if (m.indicador === 'Sectores pendientes HDD' && (!Number.isInteger(value) || !Number.isInteger(threshold))) throw new Error('Los sectores deben ser números enteros.');
  const day = dateNumber(m.fecha);
  if (!Number.isFinite(day) || day > dateNumber(today)) throw new Error('Ingrese una fecha válida que no sea futura.');
  return { indicador: m.indicador, componente: m.componente.trim(), protocolo: m.protocolo.trim(), valor: value, umbral: threshold, fecha: m.fecha };
}
// Regression over comparable measurements; projection is anchored to the last observed value.
export function assessSeries(measurements, today = limaDate()) {
  const now = dateNumber(today);
  const valid = measurements.flatMap(m => {
    try { return [validateMeasurement(m, today)]; } catch { return []; }
  }).sort((a,b) => a.fecha.localeCompare(b.fecha));
  const distinct = [...new Map(valid.map(m => [m.fecha,m])).values()];
  const latest = distinct.at(-1);
  if (!latest) return { status: 'Sin evaluación', count: 0, days: null };
  const age = now - dateNumber(latest.fecha);
  const recent = distinct.filter(m => now - dateNumber(m.fecha) <= policy.windowDays);
  const result = { latest, count: recent.length, days: null, slope: null, r2: null, age };
  if (age > policy.maxAgeDays) return { ...result, status: 'Medición desactualizada' };
  if (latest.valor >= latest.umbral) return { ...result, status: 'Umbral alcanzado', days: 0 };
  if (recent.length < policy.minSamples) return { ...result, status: 'Datos insuficientes' };
  const x = recent.map(m => dateNumber(m.fecha) - dateNumber(recent[0].fecha));
  const y = recent.map(m => m.valor);
  const mean = a => a.reduce((s,v) => s+v,0)/a.length;
  const mx = mean(x), my = mean(y);
  const xx = x.reduce((s,v) => s+(v-mx)**2,0);
  const yy = y.reduce((s,v) => s+(v-my)**2,0);
  const xy = x.reduce((s,v,i) => s+(v-mx)*(y[i]-my),0);
  const slope = xy/xx;
  const r2 = yy === 0 ? 1 : Math.min(1, xy**2/(xx*yy));
  const estimate = slope > 0 && r2 >= policy.minR2 ? (latest.umbral-latest.valor)/slope : null;
  const days = estimate !== null && estimate <= policy.windowDays ? Math.max(0, Math.ceil(estimate-age)) : null;
  return { ...result, slope, r2, days, status: days !== null && days <= policy.alertDays ? 'Intervención recomendada' : r2 < policy.minR2 ? 'Tendencia no concluyente' : 'Sin alerta inmediata' };
}
const priority = ['Umbral alcanzado','Intervención recomendada','Medición desactualizada','Datos insuficientes','Tendencia no concluyente','Sin alerta inmediata','Sin evaluación'];
export function predictiveAssessment(equipment, measurements, today = limaDate()) {
  if (equipment.estado === 'Retirado') return { status: 'No aplica (retirado)', series: [] };
  const groups = new Map();
  for (const m of measurements.filter(m => sameId(m.equipoId,equipment.id))) {
    const key = seriesKey(m);
    groups.set(key,[...(groups.get(key)||[]),m]);
  }
  const series = [...groups.entries()].map(([key,rows]) => ({ key, ...assessSeries(rows,today) })).sort((a,b) => priority.indexOf(a.status)-priority.indexOf(b.status));
  return { status: series[0]?.status || 'Sin evaluación', series };
}
export function evidenceText(s) {
  const m = s.latest;
  return m ? [m.indicador+' — '+m.componente, 'Protocolo: '+m.protocolo, 'Último valor: '+m.valor+' '+indicators[m.indicador].unit+' ('+m.fecha+')', 'Umbral técnico: '+m.umbral, 'Mediciones recientes: '+s.count, 'Pendiente diaria: '+(s.slope?.toFixed(3) ?? 'no estimable'), 'R²: '+(s.r2?.toFixed(2) ?? 'no estimable'), 'Días estimados hasta el umbral: '+(s.days ?? 'no estimable'), 'Evaluación: '+s.status, 'Estimación orientativa, sujeta a revisión técnica.'].join('; ') : '';
}
