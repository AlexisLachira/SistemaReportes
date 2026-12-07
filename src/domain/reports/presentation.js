import { round } from './indicators.js';

export const institution = ['Universidad Nacional de Piura', 'Facultad de Ingeniería Industrial'];
export const palette = ['#1757a6', '#137365', '#aa4c0b', '#6b4ca4'];
const numberFormat = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 });
export const formatCell = value => value == null ? 'N/D' : typeof value === 'number' ? numberFormat.format(round(value)) : String(value);
export const formatKpi = metric => formatCell(metric.value) + (metric.value != null && metric.unit ? ' ' + metric.unit : '');
export const appliedLabel = report => report.applied.length ? report.applied.map(pair => pair.join(' = ')).join(' · ') : 'Todos';
export const actionColumns = ['Problema', 'Evidencia', 'Acción recomendada', 'Prioridad', 'Responsable sugerido', 'Plazo sugerido'];
export const actionRows = report => report.findings?.map(row => [row.issue, row.evidence, row.action, row.priority, row.role, row.deadline]) || [];
export const emptyDiagnosis = 'Los datos disponibles no activaron las reglas de diagnóstico en este alcance.';
export const actionNote = 'Recomendaciones para revisión del administrador. Su aplicación depende de la validación técnica.';
