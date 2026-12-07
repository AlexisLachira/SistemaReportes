import * as XLSX from 'xlsx';
import { round } from './indicators.js';
import { actionColumns, actionNote, actionRows, emptyDiagnosis, institution } from './presentation.js';

const cell = value => value == null ? 'N/D' : typeof value === 'number' ? round(value) : value;

export function buildWorkbook(report) {
  const book = XLSX.utils.book_new();
  function add(name, rows) {
    const sheet = XLSX.utils.aoa_to_sheet(rows.map(row => row.map(cell)));
    const headers = rows[0] || [];
    sheet['!cols'] = headers.map((header, index) => {
      const sample = rows.slice(1, 101).map(row => String(row[index] ?? '').length);
      return { wch: Math.min(78, Math.max(13, String(header).length + 2, ...sample)) };
    });
    XLSX.utils.book_append_sheet(book, sheet, name);
  }

  add('Resumen', [
    [institution[0]], [institution[1]], [report.title],
    ['Periodo', report.period], ['Generado en Lima', report.generatedAt], ['Responsable', report.responsible],
    ...(report.priorPeriod ? [['Periodo anterior comparable', report.priorPeriod]] : []),
    ['Filtros aplicados'], ...(report.applied.length ? report.applied : [['Todos']]),
    ...(report.summary || []).map(line => [line]), ...report.notes.map(line => [line]),
  ]);
  add('Indicadores', [
    ['Indicador', 'Valor', 'Unidad', 'n / denominador', 'Criterio'],
    ...report.kpis.map(metric => [metric.label, metric.value, metric.unit, metric.sample, metric.rule]),
  ]);
  for (const [index, table] of report.tables.entries()) {
    const name = table.title === 'Comparación de periodos' ? 'Comparación' : 'Registros ' + (index + 1);
    add(name, [table.columns, ...table.rows]);
    book.Sheets[name]['!autofilter'] = { ref: book.Sheets[name]['!ref'] };
  }
  if (report.charts.length) {
    add('Datos de gráficos', [['Gráfico', 'Categoría', 'Serie', 'Valor', 'Unidad'],
      ...report.charts.flatMap(graph => graph.data.flatMap(row => Object.entries(graph.series)
        .map(([key, label]) => [graph.title, row.name, label, row[key], graph.unit || '']))),
    ]);
  }
  if (report.findings) {
    add('Diagnóstico', [['Hallazgo', 'Evidencia'], ...report.findings.map(row => [row.issue, row.evidence]),
      ...(!report.findings.length ? [[emptyDiagnosis]] : [])]);
    add('Recomendaciones', [actionColumns, ...actionRows(report), [actionNote]]);
  }
  if (report.tables.length) add('Índice de registros', [['Hoja', 'Contenido', 'Filas'],
    ...report.tables.map((table, index) => [table.title === 'Comparación de periodos' ? 'Comparación' : 'Registros ' + (index + 1), table.title, table.rows.length]),
  ]);
  return book;
}

export const downloadExcel = report => XLSX.writeFile(buildWorkbook(report), report.file + '.xlsx');
