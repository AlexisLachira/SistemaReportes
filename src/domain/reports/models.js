import { filterLabels, filterOptions, groupBy, reportFilters, reports, safeText, scopeData, workTypes } from './data.js';
import { diagnose } from './diagnosis.js';
import { breakdown, chart, comparison, hoursKpi, incidentMetrics, inventory, kpi, laboratoryRows,
  managementKpis, round, table, technicianRows, workMetrics } from './indicators.js';
import { eventLabel, periodLabel, rangeError, timeSeries } from './period.js';

const snapshot = 'La disponibilidad, el estado, el ciclo preventivo y las alertas de inventario se consultan a la fecha de generación. El sistema carece de un historial de estados de equipo para reproducir esas cifras a una fecha pasada.';
const pendingNote = 'Los pendientes se limitan a la cohorte del periodo y usan el estado actual. El historial disponible permite fechar resoluciones documentadas; no permite reproducir todos los estados abiertos a una fecha pasada.';
const durationNote = 'Los promedios en horas excluyen fechas inválidas, intervalos negativos y registros sin hora o zona horaria. n indica cuántos registros se utilizaron.';
const workNote = 'Programados, iniciados y finalizados usan fechas distintas. La tabla incluye cualquier trabajo con al menos uno de esos eventos en el intervalo. Con todo el historial también se detallan los trabajos sin fechas válidas.';
const conditionNote = 'La disponibilidad usa estados activos reconocidos. Los retirados y los de estado desconocido se detallan por separado.';

const count = (label, value, rule) => kpi(label, value, rule);
const distribution = (title, values) => chart(title, { total: 'Cantidad' }, breakdown(values));
const finalChart = (work) => chart('Mantenimientos por tipo',
  { programados: 'Programados', iniciados: 'Iniciados', finalizados: 'Finalizados', pendientes: 'Pendientes' }, work.byType);

function incidentTrend(scope, range) {
  const data = timeSeries(range, [
    ...scope.registered.map(row => ({ day: row.registered, key: 'registros' })),
    ...scope.resolved.map(row => ({ day: row.resolved, key: 'resoluciones' })),
  ]).map(row => ({ registros: 0, resoluciones: 0, ...row }));
  return chart('Evolución de incidencias', { registros: 'Registradas', resoluciones: 'Resueltas' }, data, { kind: 'line' });
}

function recurrenceChart(inc) {
  return chart('Equipos con fallas recurrentes', { total: 'Incidencias' },
    inc.recurring.slice(0, 12).map(row => ({ name: row.code, total: row.total })), { note: 'Hasta 12 equipos, ordenados por cantidad de incidencias.' });
}

function incidentReport(scope, data, range) {
  const inc = incidentMetrics(scope, range, data.today);
  const register = new Set(scope.registered);
  const resolve = new Set(scope.resolved);
  const rows = [...new Set(range.preset === 'all' ? scope.incidents : [...scope.registered, ...scope.resolved])]
    .sort((a, b) => (b.registered || '').localeCompare(a.registered || ''));
  return {
    notes: [pendingNote, durationNote, 'La tabla reúne registros y resoluciones del intervalo. Con todo el historial también muestra incidencias sin fechas verificables, que quedan fuera de los conteos por fecha.'],
    kpis: [
      count('Registradas', inc.registered, 'Fecha de registro en el periodo.'),
      count('Resueltas', inc.resolved, 'Primera resolución documentada en el periodo.'),
      count('Pendientes de la cohorte', inc.pending, 'Registradas en el periodo que siguen pendientes hoy.'),
      count('Equipos con fallas recurrentes', inc.recurring.length, 'Dos o más registros del mismo equipo en el periodo.'),
      hoursKpi('Tiempo medio hasta iniciar la atención', inc.attention, 'Horas entre el registro y el primer inicio correctivo de la cohorte.'),
    ],
    charts: [incidentTrend(scope, range), distribution('Registradas por prioridad', scope.registered.map(i => i.priority)),
      distribution('Registradas por laboratorio', scope.registered.map(i => i.lab)),
      distribution('Registradas por tipo de equipo', scope.registered.map(i => i.equipmentType)), recurrenceChart(inc)],
    tables: [table('Detalle de incidencias', ['ID', 'Código', 'Equipo', 'Laboratorio', 'Registro', 'Resolución', 'Evento en el periodo',
      'Prioridad', 'Estado actual', 'Atención (h)', 'Descripción'],
    rows.map(row => [row.id, row.code, row.equipmentType, row.lab, row.registered, row.resolved, register.has(row) && resolve.has(row)
      ? 'Registro y resolución' : register.has(row) ? 'Registro' : resolve.has(row) ? 'Resolución' : null,
    row.priority, row.state, row.attentionHours, row.description]))],
  };
}

function equipmentReport(scope, data) {
  const inv = inventory(scope.equipment, data.predictiveAvailable);
  const incidents = groupBy(scope.registered, row => row.equipmentKey);
  const completed = groupBy(scope.finished, row => row.equipmentKey);
  const latest = new Map();
  for (const work of data.works) {
    if (work.finished && work.finished <= data.today && (!latest.has(work.equipmentKey) || latest.get(work.equipmentKey) < work.finished)) {
      latest.set(work.equipmentKey, work.finished);
    }
  }
  const flags = [];
  const rows = scope.equipment.map(eq => {
    const own = incidents.get(eq.equipmentKey) || [];
    const done = completed.get(eq.equipmentKey) || [];
    const totals = workTypes.map(type => done.filter(row => row.type === type).length);
    const evaluate = eq.state !== 'Retirado' && own.length >= 2 && (eq.state === 'Dañado' || totals[0] >= 2);
    if (evaluate) flags.push([eq.code, eq.lab, eq.state, eq.acquired, own.length, totals[0], 'Evaluar condición, costo de reparación y criticidad']);
    return [eq.code, eq.equipmentType, eq.lab, eq.state, own.length, ...totals, latest.get(eq.equipmentKey) || null,
      eq.preventive.complianceLabel, eq.preventive.due, eq.predictive, own.length >= 2 ? 'Sí' : 'No', evaluate ? 'Evaluar' : '—', eq.brand, eq.model];
  });
  return {
    notes: [snapshot, conditionNote, 'Las incidencias se cuentan por fecha de registro y los mantenimientos por fecha de finalización. El último mantenimiento consulta todo el historial del equipo.',
      'La evaluación de reemplazo se sugiere si el equipo vigente tiene al menos dos incidencias en el periodo y figura dañado o registra dos correctivos finalizados. La fecha de adquisición aporta contexto técnico.'],
    kpis: [
      count('Inventario actual', inv.total, 'Equipos que coinciden con los filtros de inventario.'),
      count('Disponibles', inv.available, 'Estado actual Disponible.'),
      count('Dañados', inv.damaged, 'Estado actual Dañado.'),
      count('En mantenimiento', inv.inWork, 'Estado actual En mantenimiento.'),
      count('Retirados', inv.retired, 'Estado actual Retirado.'),
      kpi('Disponibilidad actual', inv.availability, 'Disponibles / activos con estado conocido.', '%', inv.active),
      kpi('Cumplimiento preventivo actual', inv.preventiveRate, 'Al día o próximos / activos con vencimiento calculable.', '%', inv.due),
      kpi('Cobertura predictiva actual', inv.coverage, 'Activos con evaluación concluyente vigente / activos conocidos.', '%', inv.active),
      count('Evaluación de reemplazo', flags.length, 'Equipos que cumplen el criterio técnico descrito.'),
    ],
    charts: [distribution('Estado actual del inventario', scope.equipment.map(eq => eq.state)),
      recurrenceChart(incidentMetrics(scope, { preset: 'all' }, data.today))],
    tables: [
      table('Inventario y actividad del periodo', ['Código', 'Equipo', 'Laboratorio', 'Estado actual', 'Incidencias', ...workTypes,
        'Último mantenimiento', 'Ciclo preventivo', 'Vencimiento', 'Evaluación predictiva actual', 'Recurrente', 'Reemplazo', 'Marca', 'Modelo'], rows),
      table('Evaluación técnica para reemplazo', ['Código', 'Laboratorio', 'Estado actual', 'Adquisición', 'Incidencias',
        'Correctivos finalizados', 'Revisión sugerida'], flags),
    ],
  };
}

const executionKpis = work => [
  count('Programados', work.scheduled, 'Fecha programada en el periodo.'),
  count('Iniciados', work.started, 'Fecha de inicio en el periodo.'),
  count('Finalizados', work.finished, 'Fecha de finalización en el periodo.'),
  count('Pendientes', work.pending, 'Programados en el periodo y actualmente programados o en proceso.'),
  hoursKpi('Tiempo medio de trabajos finalizados', work.duration, 'Inicio a fin de los trabajos finalizados en el periodo.'),
  kpi('Inicio en fecha', work.onTimeRate, work.onTime + ' iniciados a tiempo / programados en el periodo con inicio válido.', '%', work.onTimeSample),
];

const technicalLoad = rows => chart('Carga de trabajo técnico', { pendientes: 'Pendientes', finalizados: 'Finalizados' },
  rows.map(row => ({ name: row.label, pendientes: row.pending, finalizados: row.finished })));

function technicianReport(scope, range) {
  const work = workMetrics(scope);
  const rows = technicianRows(scope);
  const trend = timeSeries(range, scope.finished.map(row => ({ day: row.finished, key: 'total' })));
  return {
    notes: [workNote, durationNote, 'La carga incluye el estado actual, el volumen y la composición de los trabajos. Los conteos y los tiempos describen actividad y pueden depender de la complejidad de los casos.'],
    kpis: [...executionKpis(work), hoursKpi('Tiempo medio de reparación correctiva', work.mttr, 'Inicio a fin de los correctivos finalizados en el periodo.')],
    charts: [technicalLoad(rows), finalChart(work), chart('Tendencia de trabajos finalizados', { total: 'Finalizados' }, trend, { kind: 'line' })],
    tables: [
      table('Actividad por técnico', ['Técnico', 'Estado actual', 'Programados', 'Iniciados', 'Finalizados',
        'Pendientes', 'Reparación (h)', 'n reparación', 'Inicio en fecha (%)', 'n programación'],
      rows.map(row => [row.label, row.state, row.scheduled, row.started, row.finished, row.pending,
        row.mttr.value, row.mttr.sample, row.onTimeRate, row.onTimeSample])),
      table('Distribución por técnico y mantenimiento', ['Técnico', 'Tipo', 'Programados', 'Iniciados', 'Finalizados', 'Pendientes'],
        rows.flatMap(row => row.byType.map(type => [row.label, type.name, type.programados, type.iniciados, type.finalizados, type.pendientes]))),
    ],
  };
}

function availabilityChart(labs) {
  return chart('Disponibilidad actual por laboratorio', { availability: 'Disponibilidad (%)' },
    [...labs].sort((a, b) => (a.availability ?? 101) - (b.availability ?? 101)), { max: 100, unit: '%' });
}

function labReport(scope, data) {
  const labs = laboratoryRows(scope, data);
  const inv = inventory(scope.equipment, data.predictiveAvailable);
  return {
    notes: [snapshot, conditionNote, 'La tasa de incidencias expresa registros del periodo por cada 100 equipos activos del inventario actual. Puede superar 100 si se registran varias incidencias por equipo.'],
    kpis: [
      count('Laboratorios en el alcance', labs.length, 'Laboratorios con inventario o actividad en el periodo.'),
      count('Inventario actual', inv.total, 'Equipos del inventario filtrado.'),
      kpi('Disponibilidad actual', inv.availability, 'Disponibles / activos con estado conocido.', '%', inv.active),
      count('Preventivos vencidos', inv.overdue.length, 'Equipos activos con ciclo preventivo vencido hoy.'),
      count('Alertas predictivas', inv.alerts, 'Equipos activos con alerta vigente hoy.'),
    ],
    charts: [availabilityChart(labs), chart('Actividad del periodo por laboratorio', { incidents: 'Incidencias', maintenance: 'Mantenimientos finalizados' }, labs),
      chart('Incidencias por cada 100 equipos activos', { incidentsPer100: 'Incidencias por 100 equipos' }, labs)],
    tables: [table('Comparación entre laboratorios', ['Laboratorio', 'Inventario', 'Activos', 'Disponibles', 'Dañados', 'En mantenimiento',
      'Retirados', 'Sin estado', 'Disponibilidad (%)', 'Incidencias', 'Incidencias por 100 activos', 'Mantenimientos finalizados',
      'Preventivos vencidos', 'Alertas predictivas', 'Equipos recurrentes'],
    labs.map(lab => [lab.name, lab.total, lab.active, lab.available, lab.damaged, lab.inWork, lab.retired, lab.unknown,
      lab.availability, lab.incidents, lab.incidentsPer100, lab.maintenance, lab.overdue.length, lab.alerts, lab.recurring]))],
  };
}

function maintenanceReport(scope) {
  const work = workMetrics(scope);
  return {
    notes: [workNote, durationNote, 'El tiempo declarado por el técnico se presenta como un dato separado. El cumplimiento compara el día de inicio con el día programado y excluye trabajos con inicio no verificable.'],
    kpis: [...executionKpis(work), hoursKpi('MTTR correctivo', work.mttr, 'Inicio a fin de los correctivos finalizados en el periodo.')],
    charts: [finalChart(work)],
    tables: [table('Detalle de mantenimientos', ['ID', 'Tipo', 'Código', 'Equipo', 'Laboratorio', 'Técnico', 'Programación', 'Inicio', 'Fin',
      'Estado actual', 'Actividades', 'Resultado o diagnóstico', 'Inicio en fecha', 'Duración medida (h)', 'Tiempo declarado (h)', 'Evidencia predictiva'],
    scope.workRows.map(row => [row.id, row.type, row.code, row.equipmentType, row.lab, row.technician, row.scheduled, eventLabel(row.startValue), eventLabel(row.endValue),
      row.state, row.activities, row.result, row.scheduled && row.started && (!row.finished || row.started <= row.finished)
        ? row.started <= row.scheduled ? 'A tiempo' : 'Fuera de fecha' : null, row.hours, row.reportedHours, row.evidence]))],
  };
}

function managementReport(scope, data, range, filters) {
  const inc = incidentMetrics(scope, range, data.today);
  const inv = inventory(scope.equipment, data.predictiveAvailable);
  const work = workMetrics(scope);
  const labs = laboratoryRows(scope, data);
  const compare = comparison(scope, data, range, prior => scopeData(data, 'gerencial', filters, prior));
  const findings = diagnose(scope, data, range, compare);
  const delta = compare.rows[0].difference;
  const comparisonText = delta === null ? 'No hay un periodo anterior comparable para este rango.'
    : delta === 0 ? 'El número de incidencias registradas se mantuvo frente al intervalo anterior equivalente.'
      : 'Frente al intervalo anterior equivalente se registraron ' + Math.abs(delta) + (delta > 0 ? ' incidencias más.' : ' incidencias menos.');
  const attention = findings.slice(0, 3).map(row => row.issue.toLocaleLowerCase('es')).join(', ');
  const summary = [
    'En el periodo se registraron ' + inc.registered + ' incidencias, se documentaron ' + inc.resolved + ' resoluciones y se finalizaron '
      + work.finished + ' mantenimientos. De los trabajos programados en el intervalo, ' + work.pending + ' siguen pendientes. ' + comparisonText,
    'El inventario filtrado contiene ' + inv.total + ' equipos. Disponibles hoy: ' + inv.available + ' de ' + inv.active
      + ' activos con estado conocido. ' + (attention ? 'La revisión gerencial identifica ' + attention + '.'
        : 'Los datos disponibles no activaron las reglas de diagnóstico para estos filtros.'),
  ];
  return {
    summary, findings, priorPeriod: compare.comparable ? periodLabel(compare.priorRange) : 'N/D',
    notes: [snapshot, pendingNote, durationNote, 'Los filtros de tipo de mantenimiento, técnico y prioridad se aplican a los eventos que tienen ese atributo. Los indicadores de inventario mantienen los filtros de laboratorio, tipo de equipo y código patrimonial. El tipo de mantenimiento no redefine la cohorte de incidencias.'],
    kpis: [
      ...managementKpis(scope, data, range),
      kpi('Variación de incidencias registradas', compare.rows[0].relative,
        'Cambio porcentual frente al periodo anterior equivalente. N/D cuando no existe una base distinta de cero.', '%'),
    ],
    charts: [
      incidentTrend(scope, range),
      chart('Incidencias registradas frente a resueltas', { total: 'Incidencias' }, [
        { name: 'Registradas', total: inc.registered }, { name: 'Resueltas', total: inc.resolved },
      ]),
      chart('Finalizados por tipo', { finalizados: 'Finalizados' }, work.byType),
      availabilityChart(labs),
      chart('Cumplimiento preventivo actual', { total: 'Equipos' }, [
        { name: 'Al día o próximos', total: inv.upToDate }, { name: 'Vencidos', total: inv.overdue.length },
        { name: 'Sin vencimiento calculable', total: inv.active - inv.due },
      ]),
      chart('Alertas predictivas activas por laboratorio', { alerts: 'Equipos con alerta' }, labs),
      technicalLoad(technicianRows(scope)), recurrenceChart(inc),
    ],
    tables: [
      table('Comparación de periodos', ['Indicador', 'Periodo seleccionado', 'Periodo anterior', 'Variación absoluta',
        'Variación (%)', 'Tendencia', 'Interpretación'], compare.rows.map(row => [
        row.label, row.value, row.prior, row.difference == null ? null
          : row.deltaUnit ? round(row.difference) + ' ' + row.deltaUnit : row.difference,
        row.relative, row.trend, row.context,
      ])),
      table('Detalle de incidencias críticas pendientes', ['ID', 'Código patrimonial', 'Laboratorio', 'Registro', 'Estado actual'],
        inc.critical.map(row => [row.id, row.code, row.lab, row.registered, row.state])),
      table('Detalle de preventivos vencidos', ['Código patrimonial', 'Laboratorio', 'Fecha de vencimiento'],
        inv.overdue.map(row => [row.code, row.lab, row.preventive.due])),
      table('Detalle de alertas predictivas activas', ['Código patrimonial', 'Laboratorio', 'Evaluación'],
        inv.alerting.map(row => [row.code, row.lab, row.predictive])),
      table('Detalle de recurrencia', ['Código patrimonial', 'Laboratorio del primer registro mostrado', 'Incidencias'],
        inc.recurring.map(row => [row.code, row.lab, row.total])),
    ],
  };
}

const builders = {
  incidencias: incidentReport, equipos: equipmentReport, tecnicos: (scope, _data, range) => technicianReport(scope, range),
  laboratorios: labReport, mantenimientos: maintenanceReport, gerencial: managementReport,
};

const generatedFormat = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', dateStyle: 'medium', timeStyle: 'short' });

export function buildReport(data, reportId, range, filters = {}, metadata = {}) {
  if (rangeError(range)) return null;
  const scope = scopeData(data, reportId, filters, range);
  const options = filterOptions(data, reportId);
  const applied = [...reportFilters(reportId), ...(reportId === 'incidencias' ? ['search'] : [])]
    .filter(key => filters[key]?.trim())
    .map(key => [filterLabels[key], options[key]?.find(option => option.value === filters[key])?.label || safeText(filters[key])]);
  const report = builders[reportId](scope, data, range, filters);
  if (!data.predictiveAvailable && ['gerencial', 'equipos', 'laboratorios'].includes(reportId)) {
    report.notes.push('El servicio de mediciones predictivas no está disponible. La cobertura y las alertas se muestran como N/D.');
  }
  if (!data.auditAvailable && ['incidencias', 'gerencial'].includes(reportId)) {
    report.notes.push('El historial de incidencias no está disponible. Solo se incluyen resoluciones respaldadas por correctivos finalizados.');
  }
  const title = reportId === 'gerencial' ? 'Informe gerencial de mantenimiento' : 'Reporte de ' + reports[reportId].name.toLocaleLowerCase('es');
  if (metadata.demo) report.notes.unshift('Datos ficticios de demostración. Fecha de referencia ' + data.today + '.');
  return {
    ...report, id: reportId, title: title + (metadata.demo ? ' · Demostración' : ''),
    period: periodLabel(range), applied, generatedAt: generatedFormat.format(metadata.now || new Date()),
    responsible: metadata.responsible || 'Administrador',
    file: 'UNP_' + (metadata.demo ? 'DEMO_' : '') + reportId + '_' + (range.end || data.today),
  };
}
