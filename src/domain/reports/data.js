import { preventiveSchedule } from '../maintenance.js';
import { predictiveAssessment } from '../predictive.js';
import { elapsedHours, eventDay, inRange } from './period.js';

export const workTypes = ['Correctivo', 'Preventivo', 'Predictivo'];
export const equipmentStates = ['Disponible', 'Dañado', 'En mantenimiento', 'Retirado'];
export const activeStates = equipmentStates.slice(0, 3);
export const alertStates = ['Umbral alcanzado', 'Intervención recomendada'];
export const evaluatedStates = [...alertStates, 'Sin alerta inmediata'];

export const reports = {
  incidencias: { name: 'Incidencias', filters: ['priority', 'technician', 'state'] },
  equipos: { name: 'Equipos', filters: ['state'] },
  tecnicos: { name: 'Técnicos', filters: ['workType', 'technician', 'state', 'priority'] },
  laboratorios: { name: 'Laboratorios', filters: [] },
  mantenimientos: { name: 'Mantenimientos', filters: ['workType', 'technician', 'state', 'priority'] },
  gerencial: { name: 'Gerencial', filters: ['workType', 'technician', 'priority'] },
};

export const filterLabels = {
  lab: 'Laboratorio', equipmentType: 'Tipo de equipo', workType: 'Tipo de mantenimiento',
  technician: 'Técnico', state: 'Estado', priority: 'Prioridad', code: 'Código patrimonial', search: 'Búsqueda',
};

const closedStates = ['Reparada', 'Cerrada', 'Resuelta'];
const repairEvents = new Set(['Finalizó mantenimiento', ...closedStates.map(state => 'Cambió estado a ' + state)]);
const legacyTech = 'Técnico sin ficha';
const byId = rows => new Map(rows.map(row => [String(row.id), row]));
export function groupBy(rows, getKey) {
  const groups = new Map();
  for (const row of rows) {
    const key = getKey(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

export function safeText(value, privateTerms = []) {
  if (typeof value !== 'string') return null;
  let output = value.trim()
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[enlace omitido]')
    .replace(/\b(?:contrase(?:ñ|n)a|password|token|clave|secreto)\b\s*[:=]?\s*[^\n;,.]*/giu, '[credencial omitida]')
    .replace(/\b(?:dni|tel[eé]fono|correo|reportante|nombre completo)\b\s*[:=]\s*[^\n;,.]*/giu, '[dato omitido]')
    .replace(/[^\s,;:]+@[^\s,;:]+\.[^\s,;:]+/gu, '[correo omitido]')
    .replace(/(?<!\d)(?:\+51[ -]?)?9(?:[ -]?\d){8}(?!\d)|(?<!\d)\d{8}(?!\d)/g, '[número omitido]');
  for (const term of privateTerms) {
    output = output.replace(new RegExp(term.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&'), 'giu'), '[dato omitido]');
  }
  return output || null;
}

function evidence(work, privateTerms) {
  if (work.tipoMantenimiento !== 'Predictivo') return null;
  const saved = work.evidenciaPredictiva;
  const reading = saved?.latest;
  const text = reading && Number.isFinite(reading.valor) && Number.isFinite(reading.umbral)
    ? [
      reading.indicador, reading.componente, eventDay(saved.assessedOn),
      'Lectura ' + reading.valor + ' ' + (reading.unidad || '') + ' / umbral ' + reading.umbral,
      saved.status, Number.isFinite(saved.count) ? saved.count + ' lecturas' : null,
      Number.isFinite(saved.r2) ? 'R² ' + saved.r2.toFixed(2) : null,
      Number.isFinite(saved.days) ? saved.days + ' días estimados hasta el umbral' : null,
    ].filter(Boolean).join(' · ') : work.evidenciaCondicion;
  return safeText(text, privateTerms);
}

const eventValue = value => eventDay(value) ? value : null;
const sortDate = value => Date.parse(value.length === 10 ? value + 'T00:00:00-05:00' : value);
const orderedDates = dates => dates.filter(Boolean).sort((a, b) => sortDate(a) - sortDate(b));

export function prepareData({ equipos, incidencias, mantenimientos, tecnicos, historial, mediciones }, today) {
  const equipmentById = byId(equipos);
  const equipmentByCode = new Map(equipos.filter(eq => eq.codigoPatrimonial).map(eq => [eq.codigoPatrimonial, eq]));
  const technicians = tecnicos.map(t => ({
    id: String(t.id), label: t.codigo || 'Técnico ' + t.id, state: ['Activo', 'Inactivo'].includes(t.estado) ? t.estado : 'Sin estado',
  }));
  const techById = byId(technicians);
  const incidentsById = byId(incidencias);
  const findEquipment = (id, code) => id != null && id !== '' ? equipmentById.get(String(id)) : equipmentByCode.get(code);
  const incidentEquipment = incident => findEquipment(incident.equipoId, incident.codigoEquipo);
  const dimensions = (row, eq) => ({
    equipmentKey: eq ? String(eq.id) : row.equipoId != null && row.equipoId !== '' ? String(row.equipoId)
      : row.codigoEquipo ? 'código/' + row.codigoEquipo : null,
    code: row.codigoEquipo || eq?.codigoPatrimonial || 'Sin código',
    lab: row.laboratorio || eq?.laboratorio || 'Sin laboratorio',
    equipmentType: row.tipoEquipo || eq?.tipoEquipo || 'Sin tipo',
  });

  const privateTerms = [...new Set([
    ...incidencias.map(i => i.reportante),
    ...(historial || []).map(event => event.usuario),
    ...tecnicos.flatMap(t => [t.nombre, [t.nombres, t.apellidos].filter(Boolean).join(' ')]),
  ].filter(value => typeof value === 'string' && value.trim().length >= 4).map(value => value.trim()))]
    .sort((a, b) => b.length - a.length);

  const works = mantenimientos.map(m => {
    const incident = incidentsById.get(String(m.incidenciaId));
    const eq = m.equipoId != null && m.equipoId !== '' ? equipmentById.get(String(m.equipoId))
      : incident ? incidentEquipment(incident) : findEquipment(null, m.codigoEquipo);
    const scheduled = eventDay(m.fechaProgramada);
    const started = eventDay(m.fechaInicio);
    const finished = eventDay(m.fechaFin);
    const technician = techById.get(String(m.tecnicoId));
    const technicianId = m.tecnicoId == null || m.tecnicoId === '' ? '' : String(m.tecnicoId);
    const reportedHours = Number(m.tiempoEmpleado);
    const incomplete = !finished && (m.fechaFin || m.estado === 'Finalizado'
      || (!started && (m.fechaInicio || m.estado === 'En proceso')));
    return {
      ...dimensions(incident || m, eq), id: String(m.id), incidentId: m.incidenciaId == null ? null : String(m.incidenciaId),
      technicianId, technician: technician?.label || (technicianId ? legacyTech + ' ' + technicianId : 'Sin asignar'),
      type: workTypes.includes(m.tipoMantenimiento) ? m.tipoMantenimiento : 'Sin tipo',
      priority: incident?.prioridad || m.prioridad || 'Sin prioridad',
      state: finished ? 'Finalizado' : incomplete ? 'Fechas incompletas' : started ? 'En proceso' : 'Programado',
      scheduled, started, finished, startValue: eventValue(m.fechaInicio), endValue: eventValue(m.fechaFin),
      hours: elapsedHours(m.fechaInicio, m.fechaFin),
      reportedHours: Number.isFinite(reportedHours) && reportedHours > 0 ? reportedHours : null,
      activities: safeText(m.actividades, privateTerms), result: safeText(m.resultado || m.diagnostico, privateTerms),
      evidence: evidence(m, privateTerms),
    };
  });
  const corrective = groupBy(works.filter(m => m.type === 'Correctivo'), m => m.incidentId);
  const audits = groupBy((historial || []).filter(h => repairEvents.has(h.accion)), h => String(h.incidenciaId));
  const incidents = incidencias.map(i => {
    const own = corrective.get(String(i.id)) || [];
    const registered = eventDay(i.fecha);
    const resolved = orderedDates([
      ...own.map(m => m.endValue),
      ...(audits.get(String(i.id)) || []).map(h => eventValue(h.fecha)),
    ].filter(date => date && (!registered || eventDay(date) >= registered)))[0];
    const firstStart = orderedDates(own.map(m => m.startValue).filter(date => date && (!registered || eventDay(date) >= registered)))[0];
    const eq = incidentEquipment(i);
    return {
      ...dimensions(i, eq), id: String(i.id), registered, resolved: eventDay(resolved),
      equipmentCritical: eq?.criticidad === 'Crítica',
      state: i.estado || 'Sin estado', priority: i.prioridad || 'Sin prioridad',
      technicianIds: [...new Set(own.map(m => m.technicianId).filter(Boolean))],
      pending: i.estado && !closedStates.includes(i.estado), resolutionUnknown: closedStates.includes(i.estado) && !resolved,
      attentionHours: elapsedHours(i.fecha, firstStart),
      description: safeText(i.descripcion, privateTerms),
    };
  });

  const validMaintenance = mantenimientos.map(m => ({
    ...m,
    fechaInicio: eventValue(m.fechaInicio),
    fechaProgramada: eventDay(m.fechaProgramada),
    fechaFin: eventDay(m.fechaFin) && eventDay(m.fechaFin) <= today ? m.fechaFin : null,
  }));
  const equipment = equipos.map(eq => ({
    ...dimensions({}, eq), state: equipmentStates.includes(eq.estado) ? eq.estado : 'Sin estado',
    brand: safeText(eq.marca), model: safeText(eq.modelo),
    acquired: eventDay(eq.fechaAdquisicion), criticality: eq.criticidad || 'Sin criticidad',
    preventive: preventiveSchedule(eq, validMaintenance, incidencias, today),
    predictive: Array.isArray(mediciones) || eq.estado === 'Retirado' ? predictiveAssessment(eq, mediciones, today).status : null,
  }));
  const unknownTech = [...new Map(works
    .filter(work => work.technicianId && !techById.has(work.technicianId))
    .map(work => [work.technicianId, { id: work.technicianId, label: work.technician, state: 'Sin ficha' }])).values()];
  return { equipment, incidents, works, technicians: [...technicians, ...unknownTech], today,
    predictiveAvailable: Array.isArray(mediciones), auditAvailable: Array.isArray(historial) };
}

export function reportFilters(reportId) {
  return ['lab', 'equipmentType', ...reports[reportId].filters, 'code'];
}

export function filterOptions(data, reportId) {
  const both = [...data.equipment, ...data.incidents, ...data.works];
  const unique = values => [...new Set(values)].sort((a, b) => a.localeCompare(b, 'es')).map(label => ({ value: label, label }));
  const states = {
    incidencias: data.incidents.map(row => row.state),
    equipos: [...equipmentStates, 'Sin estado'],
    tecnicos: ['Activo', 'Inactivo', 'Sin ficha', 'Sin estado'],
    mantenimientos: ['Programado', 'En proceso', 'Finalizado', 'Fechas incompletas'],
  };
  return {
    lab: unique(both.map(row => row.lab)),
    equipmentType: unique(both.map(row => row.equipmentType)),
    technician: data.technicians.map(row => ({ value: row.id, label: row.label })),
    priority: unique([...data.incidents, ...data.works].map(row => row.priority)),
    workType: unique([...workTypes, ...data.works.map(row => row.type)]),
    state: unique(states[reportId] || []),
  };
}

const normalized = text => String(text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLocaleLowerCase('es');
const matches = (value, selected) => !selected || value === selected;

export function scopeData(data, reportId, filters, range) {
  const scoped = Object.fromEntries(reportFilters(reportId).map(key => [key, filters[key]]));
  const matchesDimensions = row => matches(row.lab, scoped.lab) && matches(row.equipmentType, scoped.equipmentType)
    && normalized(row.code).includes(normalized(scoped.code));
  const equipment = data.equipment.filter(row => matchesDimensions(row) && (reportId !== 'equipos' || matches(row.state, scoped.state)));
  const equipmentKeys = new Set(equipment.map(row => row.equipmentKey));
  const matchesInventory = row => reportId !== 'equipos' || !scoped.state || equipmentKeys.has(row.equipmentKey);
  const technicians = data.technicians.filter(row => matches(row.id, scoped.technician)
    && (reportId !== 'tecnicos' || matches(row.state, scoped.state)));
  const technicianIds = new Set(technicians.map(row => row.id));
  const works = data.works.filter(row => matchesDimensions(row) && matchesInventory(row)
    && matches(row.type, scoped.workType) && matches(row.priority, scoped.priority) && matches(row.technicianId, scoped.technician)
    && (reportId !== 'tecnicos' || !scoped.state || technicianIds.has(row.technicianId))
    && (reportId !== 'mantenimientos' || matches(row.state, scoped.state)));
  const query = reportId === 'incidencias' ? normalized(filters.search) : '';
  const incidents = data.incidents.filter(row => matchesDimensions(row) && matchesInventory(row)
    && matches(row.priority, scoped.priority) && (!scoped.technician || row.technicianIds.includes(scoped.technician))
    && (reportId !== 'incidencias' || (matches(row.state, scoped.state)
      && [row.id, row.code, row.equipmentType, row.lab, row.state, row.priority, row.description].some(value => normalized(value).includes(query)))));
  const within = day => inRange(day, range);
  const scheduled = works.filter(row => within(row.scheduled));
  const started = works.filter(row => within(row.started));
  const finished = works.filter(row => within(row.finished));
  return {
    equipment, technicians, incidents, scheduled, started, finished,
    registered: incidents.filter(row => within(row.registered)),
    resolved: incidents.filter(row => within(row.resolved)),
    pending: scheduled.filter(row => ['Programado', 'En proceso'].includes(row.state)),
    workRows: works.filter(row => range.preset === 'all' || within(row.scheduled) || within(row.started) || within(row.finished)),
  };
}
