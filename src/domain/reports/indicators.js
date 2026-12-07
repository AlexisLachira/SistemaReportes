import { activeStates, alertStates, evaluatedStates, groupBy, workTypes } from './data.js';
import { previousRange } from './period.js';

export const round = value => Math.round(value * 100) / 100;
export const percent = (count, total) => total > 0 ? (100 * count) / total : null;
export const kpi = (label, value, rule, unit = '', sample = null) => ({ label, value, rule, unit, sample });
export const table = (title, columns, rows) => ({ title, columns, rows });
export const chart = (title, series, data, options = {}) => ({ title, series, data, kind: 'bar', ...options });
export const breakdown = rows => [...groupBy(rows, row => row).entries()]
  .map(([name, entries]) => ({ name, total: entries.length }))
  .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'es'));

export function averageHours(values) {
  const valid = values.filter(value => Number.isFinite(value) && value >= 0);
  return { value: valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null, sample: valid.length };
}

export const hoursKpi = (label, metric, rule) => kpi(label, metric.value, rule, 'h', metric.sample);

export function inventory(equipment, predictiveAvailable) {
  const active = equipment.filter(row => activeStates.includes(row.state));
  const available = active.filter(row => row.state === 'Disponible').length;
  const due = active.filter(row => row.preventive.due);
  const overdue = due.filter(row => row.preventive.complianceLabel === 'Preventivo vencido');
  const alerting = active.filter(row => alertStates.includes(row.predictive));
  const evaluated = active.filter(row => evaluatedStates.includes(row.predictive));
  return {
    total: equipment.length, active: active.length, available,
    damaged: active.filter(row => row.state === 'Dañado').length,
    inWork: active.filter(row => row.state === 'En mantenimiento').length,
    retired: equipment.filter(row => row.state === 'Retirado').length,
    unknown: equipment.length - active.length - equipment.filter(row => row.state === 'Retirado').length,
    availability: percent(available, active.length),
    due: due.length, upToDate: due.length - overdue.length, overdue,
    preventiveRate: percent(due.length - overdue.length, due.length),
    alerting, evaluated: evaluated.length, alerts: predictiveAvailable ? alerting.length : null,
    coverage: predictiveAvailable ? percent(evaluated.length, active.length) : null,
  };
}

export function recurring(rows) {
  return [...groupBy(rows.filter(row => row.equipmentKey), row => row.equipmentKey)]
    .filter(([, incidents]) => incidents.length >= 2)
    .map(([key, incidents]) => ({ key, code: incidents[0].code, lab: incidents[0].lab, total: incidents.length }))
    .sort((a, b) => b.total - a.total || a.code.localeCompare(b.code));
}

export function incidentMetrics(scope, range, today) {
  const cutoff = range.preset === 'all' || range.end > today ? today : range.end;
  const cohort = scope.registered.filter(row => row.registered <= cutoff);
  const resolvedByEnd = cohort.filter(row => row.resolved && row.resolved <= cutoff).length;
  const uncertain = cohort.filter(row => row.resolutionUnknown || !row.state || row.state === 'Sin estado').length;
  return {
    registered: scope.registered.length, resolved: scope.resolved.length,
    pending: scope.registered.filter(row => row.pending).length,
    critical: scope.registered.filter(row => row.pending && row.priority === 'Crítica'),
    uncertain, resolvedByEnd, cohort: cohort.length,
    resolutionRate: uncertain ? null : percent(resolvedByEnd, cohort.length),
    attention: averageHours(scope.registered.map(row => row.attentionHours)),
    recurring: recurring(scope.registered),
  };
}

export function workMetrics(scope) {
  const withStart = scope.scheduled.filter(row => row.started && (!row.finished || row.started <= row.finished));
  const onTime = withStart.filter(row => row.started <= row.scheduled).length;
  const byType = [...workTypes, ...new Set(scope.workRows.map(row => row.type).filter(type => !workTypes.includes(type)))]
    .map(type => ({
      name: type, programados: scope.scheduled.filter(row => row.type === type).length,
      iniciados: scope.started.filter(row => row.type === type).length,
      finalizados: scope.finished.filter(row => row.type === type).length,
      pendientes: scope.pending.filter(row => row.type === type).length,
    }));
  return {
    scheduled: scope.scheduled.length, started: scope.started.length, finished: scope.finished.length,
    pending: scope.pending.length, onTime, onTimeSample: withStart.length, onTimeRate: percent(onTime, withStart.length), byType,
    mttr: averageHours(scope.finished.filter(row => row.type === 'Correctivo').map(row => row.hours)),
    duration: averageHours(scope.finished.map(row => row.hours)),
  };
}

export function laboratoryRows(scope, data) {
  const groupedEquipment = groupBy(scope.equipment, row => row.lab);
  const groupedIncidents = groupBy(scope.registered, row => row.lab);
  const groupedWorks = groupBy(scope.finished, row => row.lab);
  const labs = [...new Set([...groupedEquipment.keys(), ...groupedIncidents.keys(), ...groupedWorks.keys()])].sort();
  return labs.map(name => {
    const counts = inventory(groupedEquipment.get(name) || [], data.predictiveAvailable);
    const incidents = groupedIncidents.get(name) || [];
    return { ...counts, name, incidents: incidents.length, incidentsPer100: percent(incidents.length, counts.active),
      maintenance: groupedWorks.get(name)?.length || 0, recurring: recurring(incidents).length };
  });
}

export function technicianRows(scope) {
  const grouped = Object.fromEntries(['scheduled', 'started', 'finished', 'pending', 'workRows']
    .map(key => [key, groupBy(scope[key], row => row.technicianId)]));
  const technicians = scope.workRows.some(row => !row.technicianId)
    ? [...scope.technicians, { id: '', label: 'Sin asignar', state: 'Sin asignar' }] : scope.technicians;
  return technicians.map(tech => {
    const own = Object.fromEntries(Object.entries(grouped).map(([key, map]) => [key, map.get(tech.id) || []]));
    return { ...tech, ...workMetrics(own) };
  });
}

export function compareMetrics(current, previous) {
  return current.map((metric, index) => {
    const prior = previous?.[index]?.value ?? null;
    const value = metric.value;
    const difference = prior == null || value == null ? null : round(value - prior);
    const relative = prior != null && prior !== 0 && difference !== null ? 100 * (value - prior) / prior : null;
    const trend = difference == null ? 'N/D' : difference > 0 ? 'Creciente' : difference < 0 ? 'Decreciente' : 'Estable';
    const context = difference == null ? 'Sin dos observaciones comparables.'
      : difference === 0 ? 'Se mantiene a dos decimales.'
        : prior === 0 ? 'Parte de cero. Variación relativa no aplicable.' : difference > 0 ? metric.rise : metric.fall;
    return { ...metric, prior, difference, relative, trend, context };
  });
}

export function managementKpis(scope, data, range) {
  const inv = inventory(scope.equipment, data.predictiveAvailable);
  const inc = incidentMetrics(scope, range, data.today);
  const work = workMetrics(scope);
  return [
    kpi('Disponibilidad actual', inv.availability, 'Equipos disponibles / activos con estado conocido hoy.', '%', inv.active),
    kpi('Tasa de resolución de la cohorte', inc.resolutionRate,
      'Incidencias de la cohorte con resolución documentada al corte / incidencias registradas hasta el corte. '
      + inc.resolvedByEnd + ' documentadas; ' + inc.uncertain + ' con información insuficiente.', '%', inc.cohort),
    hoursKpi('MTTR correctivo', work.mttr, 'Horas desde el inicio hasta el fin de correctivos finalizados en el periodo.'),
    kpi('Cumplimiento preventivo actual', inv.preventiveRate, 'Equipos activos al día o próximos / activos con vencimiento calculable hoy.', '%', inv.due),
    kpi('Cobertura predictiva actual', inv.coverage, 'Activos con evaluación concluyente vigente / activos con estado conocido hoy.', '%', inv.active),
    kpi('Alertas predictivas activas', inv.alerts, 'Equipos activos con umbral alcanzado o intervención recomendada hoy.'),
    kpi('Preventivos vencidos', inv.overdue.length, 'Equipos activos cuya fecha de vencimiento del ciclo es anterior a hoy.'),
    kpi('Incidencias críticas pendientes', inc.critical.length, 'Registros del periodo con prioridad crítica y estado actual pendiente.'),
    ...work.byType.map(type => kpi(type.name + ' · finalizados', type.finalizados, 'Mantenimientos con fecha de finalización en el periodo.')),
    kpi('Carga pendiente', work.pending, 'Trabajos programados en el periodo que siguen programados o en proceso.'),
    kpi('Equipos con fallas recurrentes', inc.recurring.length, 'Equipos identificados con dos o más incidencias registradas en el periodo.'),
  ];
}

export function periodMetrics(scope, data, range) {
  const inc = incidentMetrics(scope, range, data.today);
  const work = workMetrics(scope);
  return [
    { label: 'Incidencias registradas', value: inc.registered, rise: 'Aumentó el volumen de registros.', fall: 'Disminuyó el volumen de registros.' },
    { label: 'Incidencias resueltas', value: inc.resolved, rise: 'Se documentaron más resoluciones.', fall: 'Se documentaron menos resoluciones.' },
    { label: 'Tasa de resolución (%)', value: inc.resolutionRate, deltaUnit: 'pp', rise: 'Aumentó la proporción resuelta al corte.', fall: 'Disminuyó la proporción resuelta al corte.' },
    { label: 'MTTR correctivo (h)', value: work.mttr.value, rise: 'El tiempo medio de los correctivos medibles aumentó.', fall: 'El tiempo medio de los correctivos medibles disminuyó.' },
    ...work.byType.filter(type => workTypes.includes(type.name)).map(type => ({
      label: type.name + ' · finalizados', value: type.finalizados, rise: 'Aumentaron las finalizaciones.', fall: 'Disminuyeron las finalizaciones.',
    })),
    { label: 'Equipos con fallas recurrentes', value: inc.recurring.length, rise: 'Más equipos registraron al menos dos incidencias.', fall: 'Menos equipos registraron al menos dos incidencias.' },
  ];
}

export function comparison(scope, data, range, getPrevious) {
  const priorRange = previousRange(range);
  const elapsed = range.preset !== 'all' && range.end <= data.today;
  const previous = priorRange && elapsed ? periodMetrics(getPrevious(priorRange), data, priorRange) : null;
  return { priorRange, comparable: Boolean(previous), rows: compareMetrics(periodMetrics(scope, data, range), previous) };
}
