import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { actionColumns, actionNote, actionRows, appliedLabel, emptyDiagnosis, formatCell,
  formatKpi, institution, palette } from './presentation.js';

const pdfText = value => String(value).replaceAll('—', '-').replaceAll('→', 'a').replaceAll('≥', '>=').replaceAll('≤', '<=');
const navy = '#163557';
const muted = '#42617c';
const margin = 14;

export function buildPdf(report) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const right = width - margin;
  const bottom = height - 17;
  let y = 28;

  function room(space) {
    if (y + space <= bottom) return;
    doc.addPage();
    y = 28;
  }

  function heading(text, size = 13) {
    room(19);
    doc.setFont('helvetica', 'bold').setFontSize(size).setTextColor(navy);
    const lines = doc.splitTextToSize(pdfText(text), width - margin * 2);
    doc.text(lines, margin, y);
    y += lines.length * (size / 3) + 2;
  }

  function paragraph(text) {
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(muted);
    const lines = doc.splitTextToSize(pdfText(text), width - margin * 2);
    for (const line of lines) {
      room(5);
      doc.text(line, margin, y);
      y += 4.5;
    }
    y += 2;
  }

  function renderTable(title, columns, rows) {
    heading(title);
    if (!rows.length) {
      paragraph('Sin registros para los filtros aplicados.');
      return;
    }
    const dense = columns.length > 9;
    autoTable(doc, {
      startY: y, margin: { top: 24, right: margin, bottom: 17, left: margin },
      head: [columns.map(pdfText)], body: rows.map(row => row.map(value => pdfText(formatCell(value)))),
      styles: { font: 'helvetica', fontSize: dense ? 7 : 8, cellPadding: 2, overflow: 'linebreak', valign: 'top' },
      headStyles: { fillColor: [22, 53, 87], textColor: 255 },
      alternateRowStyles: { fillColor: [239, 245, 250] },
      horizontalPageBreak: dense,
      horizontalPageBreakRepeat: dense ? [0] : undefined,
      rowPageBreak: 'avoid',
    });
    y = doc.lastAutoTable.finalY + 11;
  }

  function renderChart(graph) {
    const keys = Object.keys(graph.series);
    const points = graph.data;
    if (!points.some(row => keys.some(key => Number.isFinite(row[key])))) {
      heading(graph.title);
      paragraph('Sin valores disponibles para graficar.');
      return;
    }
    for (let start = 0; start < points.length; start += 30) {
      const batch = points.slice(start, start + 30);
      room(84);
      heading(graph.title + (points.length > 30 ? ' · ' + (start + 1) + '–' + (start + batch.length) : ''));
      const left = margin + 14;
      const top = y + 2;
      const base = top + 40;
      const plotWidth = right - left - 3;
      const axisMax = graph.max || Math.max(1, ...points.flatMap(row => keys.map(key => row[key] || 0)));
      const step = plotWidth / batch.length;
      const x = (index) => left + (index + 0.5) * step;
      const v = value => base - (Number(value) / axisMax) * (base - top);
      doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(muted);
      for (const tick of [0, 0.25, 0.5, 0.75, 1]) {
        const value = tick * axisMax;
        doc.setDrawColor('#d5e1ec').setLineWidth(0.15).line(left, v(value), right, v(value));
        doc.text(formatCell(value) + (graph.unit || ''), left - 2, v(value) + 1, { align: 'right' });
      }
      keys.forEach((key, seriesIndex) => {
        const color = palette[seriesIndex % palette.length];
        doc.setDrawColor(color).setFillColor(color).setLineWidth(0.65);
        batch.forEach((row, index) => {
          const value = row[key];
          if (!Number.isFinite(value)) return;
          if (graph.kind === 'line') {
            const prior = batch[index - 1]?.[key];
            if (Number.isFinite(prior)) doc.line(x(index - 1), v(prior), x(index), v(value));
            doc.circle(x(index), v(value), 0.8, 'F');
          } else if (value !== 0) {
            const barWidth = (step * 0.8) / keys.length;
            doc.rect(x(index) - step * 0.4 + seriesIndex * barWidth, v(value), barWidth * 0.92, base - v(value), 'F');
          }
        });
        const legendX = left + seriesIndex * 58;
        doc.rect(legendX, base + 19, 3, 2.2, 'F');
        doc.text(pdfText(graph.series[key]), legendX + 5, base + 21);
      });
      const labelStep = Math.ceil(batch.length / 9);
      batch.forEach((row, index) => {
        if (index % labelStep) return;
        const label = pdfText(row.name);
        const lines = doc.splitTextToSize(label, Math.max(16, step * labelStep - 2));
        doc.text(lines.slice(0, 3), x(index), base + 4, { align: 'center' });
      });
      y = base + 29;
    }
    if (graph.note) paragraph(graph.note);
  }

  heading(report.title, 20);
  paragraph('Periodo: ' + report.period);
  paragraph('Generado en Lima: ' + report.generatedAt + '   |   Responsable: ' + report.responsible);
  paragraph('Filtros: ' + appliedLabel(report));
  if (report.priorPeriod) paragraph('Periodo anterior comparable: ' + report.priorPeriod);
  if (report.summary) {
    heading('Resumen ejecutivo');
    report.summary.forEach(paragraph);
  }
  renderTable('Indicadores', ['Indicador', 'Valor', 'n / denominador', 'Criterio y fecha de referencia'],
    report.kpis.map(metric => [metric.label, formatKpi(metric), metric.sample, metric.rule]));
  if (report.tables[0]?.title === 'Comparación de periodos') {
    const compared = report.tables[0];
    renderTable(compared.title, compared.columns, compared.rows);
  }
  report.charts.forEach(renderChart);
  if (report.findings) {
    heading('Diagnóstico gerencial');
    if (!report.findings.length) paragraph(emptyDiagnosis);
    report.findings.forEach(row => paragraph(row.issue + '. ' + row.evidence + '.'));
    renderTable('Plan de acción recomendado', actionColumns, actionRows(report));
    paragraph(actionNote);
  }
  for (const table of report.tables.filter(table => table.title !== 'Comparación de periodos')) {
    renderTable(table.title, table.columns, table.rows);
  }
  heading('Criterios y limitaciones');
  report.notes.forEach(paragraph);
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFillColor(navy).rect(0, 0, width, 17, 'F');
    doc.setFont('helvetica', 'bold').setTextColor('#ffffff').setFontSize(10);
    doc.text(institution[0], margin, 10.5);
    doc.setFont('helvetica', 'normal').setFontSize(9);
    doc.text(institution[1], right, 10.5, { align: 'right' });
    doc.setDrawColor('#d5e1ec').line(margin, height - 13, right, height - 13);
    doc.setTextColor(muted).setFontSize(8);
    doc.text(pdfText(report.period), margin, height - 8);
    doc.text('Página ' + page + ' de ' + pages, right, height - 8, { align: 'right' });
  }
  return doc;
}

export const downloadPdf = report => buildPdf(report).save(report.file + '.pdf');
