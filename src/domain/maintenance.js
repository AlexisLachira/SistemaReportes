export const sameId = (a, b) => a != null && b != null && String(a) === String(b);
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
  const d = new Date(date);
  if (!Number.isFinite(d.getTime())) return null;
  const day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}
export function preventiveSchedule(equipment, maintenance, incidents = [], today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())) {
  if (equipment.estado === 'Retirado') return { label: 'No aplica (retirado)', complianceLabel: 'No aplica (retirado)', due: null, dueDays: null, scheduled: null, next: null, last: null };
  const own = maintenance.filter(m => m.tipoMantenimiento === 'Preventivo' && maintenanceForEquipment(m, equipment, incidents));
  const active = own.find(m => maintenanceState(m) === 'En proceso');
  const pending = own.filter(m => maintenanceState(m) === 'Programado' && m.fechaProgramada).sort((a, b) => a.fechaProgramada.localeCompare(b.fechaProgramada))[0];
  const last = own.filter(m => m.fechaFin).sort((a, b) => new Date(b.fechaFin) - new Date(a.fechaFin))[0];
  const due = addMonths(last?.fechaFin || equipment.fechaAdquisicion, Number(last?.frecuenciaMeses) || 6);
  const dueDays = due ? (new Date(due) - new Date(today)) / 86400000 : null;
  const complianceLabel = dueDays === null ? 'Sin programación' : dueDays < 0 ? 'Preventivo vencido' : dueDays <= 30 ? 'Preventivo próximo' : 'Preventivo al día';
  const tracking = { due, dueDays, complianceLabel, scheduled: active?.fechaProgramada || pending?.fechaProgramada || null };
  const next = pending?.fechaProgramada || due;
  if (active) return { ...tracking, label: 'Preventivo en proceso', next: active.fechaProgramada, last: last?.fechaFin };
  if (!next) return { ...tracking, label: 'Sin programación', next: null, last: last?.fechaFin };
  const days = (new Date(next) - new Date(today)) / 86400000;
  return { ...tracking, label: days < 0 ? 'Preventivo vencido' : pending ? 'Preventivo programado' : days <= 30 ? 'Preventivo próximo' : 'Preventivo al día', next, last: last?.fechaFin };
}

export const equipmentCanBeScheduled = (equipment, incidents = []) => equipment.estado === 'Disponible' && !incidents.some(i => incidentForEquipment(i, equipment) && i.estado !== 'Cerrada');
export const canExecuteMaintenance = (maintenance, user) => user?.rol === 'tecnico' && sameId(maintenance.tecnicoId, user.id);
