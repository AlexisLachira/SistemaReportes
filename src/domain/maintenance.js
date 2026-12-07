import { limaDate } from '../../backend/predictive-measurement.mjs';

export { limaDate };

export const sameId = (a, b) => a != null && b != null && String(a) === String(b);

const DAY_MS = 86400000;

function normalizeDateString(value) {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const t = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value ? value : null;
  }
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  return limaDate(d);
}

export const incidentForEquipment = (incident, equipment) => incident.equipoId
  ? sameId(incident.equipoId, equipment.id)
  : incident.codigoEquipo === equipment.codigoPatrimonial;

export const maintenanceForEquipment = (maintenance, equipment, incidents = []) => {
  if (maintenance.equipoId) return sameId(maintenance.equipoId, equipment.id);
  if (maintenance.incidenciaId) return incidents.some(i => sameId(i.id, maintenance.incidenciaId) && incidentForEquipment(i, equipment));
  return maintenance.codigoEquipo === equipment.codigoPatrimonial;
};

export const completedMaintenance = m => Boolean(m.fechaFin);
export const maintenanceState = m => m.fechaFin ? 'Finalizado' : m.fechaInicio ? 'En proceso' : 'Programado';
export const userName = user => user?.nombre || [user?.nombres, user?.apellidos].filter(Boolean).join(' ') || user?.codigo || 'Usuario';

export function addMonths(date, months) {
  const normalized = normalizeDateString(date);
  if (!normalized || !Number.isInteger(months) || months < 1 || months > 60) return null;
  const d = new Date(`${normalized}T00:00:00Z`);
  if (!Number.isFinite(d.getTime())) return null;
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

export function preventiveSchedule(equipment, maintenance, incidents = [], today = limaDate()) {
  if (equipment.estado === 'Retirado') {
    return {
      label: 'No aplica (retirado)',
      complianceLabel: 'No aplica (retirado)',
      due: null,
      dueDays: null,
      scheduled: null,
      executionState: null,
      frequencyMonths: null,
      next: null,
      last: null
    };
  }
  const own = maintenance.filter(m => m.tipoMantenimiento === 'Preventivo' && maintenanceForEquipment(m, equipment, incidents));
  const active = own.find(m => maintenanceState(m) === 'En proceso');
  const pending = own
    .filter(m => maintenanceState(m) === 'Programado' && m.fechaProgramada)
    .sort((a, b) => a.fechaProgramada.localeCompare(b.fechaProgramada))[0];
  const last = own
    .filter(m => normalizeDateString(m.fechaFin))
    .sort((a, b) => new Date(b.fechaFin) - new Date(a.fechaFin))[0];

  const frequencyMonths = [last?.frecuenciaMeses, equipment.frecuenciaPreventivoMeses, equipment.frecuenciaMeses]
    .map(Number)
    .find(months => Number.isInteger(months) && months >= 1 && months <= 60) ?? 6;
  const baseDate = last?.fechaFin || equipment.fechaAdquisicion;
  const due = addMonths(baseDate, frequencyMonths);
  const normalizedToday = normalizeDateString(today) || limaDate();
  const dueDays = due ? Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${normalizedToday}T00:00:00Z`)) / DAY_MS) : null;
  const complianceLabel = dueDays === null
    ? 'Sin programación'
    : dueDays < 0
      ? 'Preventivo vencido'
      : dueDays <= 30
        ? 'Preventivo próximo'
        : 'Preventivo al día';
  const scheduled = active?.fechaProgramada || pending?.fechaProgramada || null;
  const executionState = active ? 'En proceso' : pending ? 'Programado' : last ? 'Finalizado' : null;
  const lastDate = normalizeDateString(last?.fechaFin) || last?.fechaFin || null;
  const tracking = { due, dueDays, complianceLabel, scheduled, executionState, frequencyMonths };
  const next = scheduled || due;

  if (active) return { ...tracking, label: 'Preventivo en proceso', next: active.fechaProgramada, last: lastDate };
  if (!next) return { ...tracking, label: 'Sin programación', next: null, last: lastDate };
  const nextNorm = normalizeDateString(next) || next;
  const days = Math.round((Date.parse(`${nextNorm}T00:00:00Z`) - Date.parse(`${normalizedToday}T00:00:00Z`)) / DAY_MS);
  return {
    ...tracking,
    label: days < 0 ? 'Preventivo vencido' : pending ? 'Preventivo programado' : days <= 30 ? 'Preventivo próximo' : 'Preventivo al día',
    next,
    last: lastDate
  };
}

export const equipmentCanBeScheduled = (equipment, incidents = []) =>
  equipment.estado === 'Disponible' && !incidents.some(i => incidentForEquipment(i, equipment) && i.estado !== 'Cerrada');

export const canExecuteMaintenance = (maintenance, user) =>
  user?.rol === 'tecnico' && sameId(maintenance.tecnicoId, user.id);
