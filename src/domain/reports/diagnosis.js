import { inventory, incidentMetrics, laboratoryRows, technicianRows } from './indicators.js';

export function diagnose(scope, data, range, comparison) {
  const inv = inventory(scope.equipment, data.predictiveAvailable);
  const inc = incidentMetrics(scope, range, data.today);
  const labs = laboratoryRows(scope, data);
  const findings = [];
  const add = (issue, evidence, action, priority, role, deadline) => findings.push({ issue, evidence, action, priority, role, deadline });
  const list = (rows, getLabel) => rows.slice(0, 5).map(getLabel).join(', ') + (rows.length > 5 ? ' y ' + (rows.length - 5) + ' más' : '');
  const low = labs.filter(lab => lab.availability !== null && lab.availability < 80)
    .sort((a, b) => a.availability - b.availability);
  if (low.length) add('Disponibilidad inferior al 80 %',
    list(low, lab => lab.name + ' (' + lab.available + '/' + lab.active + ' disponibles)'),
    'Revisar el estado del inventario y priorizar la recuperación de equipos según el impacto operativo.',
    'Alta', 'Administrador', '7 días');
  const critical = scope.registered.filter(row => row.pending && (row.priority === 'Crítica' || row.equipmentCritical));
  if (critical.length) add('Incidencias pendientes con criticidad',
    critical.length + ' en la cohorte por prioridad del registro o criticidad actual del equipo. Registros '
    + list(critical, row => '#' + row.id + ' · ' + row.code),
    'Confirmar el impacto y coordinar la atención de cada incidencia crítica.', 'Alta', 'Administrador y técnico asignado', '1 día');
  if (inv.overdue.length) add('Ciclos preventivos vencidos',
    inv.overdue.length + ' equipos. Códigos ' + list(inv.overdue, row => row.code),
    'Revisar el calendario preventivo y ordenar las intervenciones según criticidad.', 'Alta', 'Administrador', '7 días');
  if (inv.alerting.length) add('Alertas predictivas activas',
    inv.alerting.length + ' equipos. ' + list(inv.alerting, row => row.code + ' (' + row.predictive + ')'),
    'Validar las lecturas y decidir si corresponde programar una intervención.', 'Alta', 'Técnico y administrador', '3 días');
  if (inc.recurring.length) add('Fallas recurrentes',
    list(inc.recurring, row => row.code + ' (' + row.total + ' registros)'),
    'Revisar el historial técnico, comprobar el diagnóstico y evaluar el equipo en función de su condición.',
    'Media', 'Técnico', '14 días');
  const tech = technicianRows(scope).filter(row => row.pending > 0).sort((a, b) => b.pending - a.pending);
  if (scope.pending.length) add('Trabajos pendientes',
    scope.pending.length + ' programados en el periodo. ' + list(tech, row => row.label + ' (' + row.pending + ')'),
    'Revisar prioridades, fechas, complejidad y disponibilidad de recursos con los técnicos.',
    'Media', 'Administrador', '7 días');
  const worsening = comparison.rows.filter((row, index) => ((index === 0 || index === 3) && row.difference > 0)
    || ((index === 1 || index === 2) && row.difference < 0));
  if (worsening.length) add('Variaciones que requieren revisión',
    list(worsening, row => row.label + ' (' + (row.difference > 0 ? '+' : '') + row.difference + (row.deltaUnit ? ' ' + row.deltaUnit : '') + ')'),
    'Revisar los registros y el tamaño de las muestras antes de definir medidas.',
    'Media', 'Administrador', '14 días');
  return findings;
}
