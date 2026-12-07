import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { prepareData, reports, scopeData } from '../src/domain/reports/data.js';
import { buildPdf } from '../src/domain/reports/exportPdf.js';
import { buildWorkbook } from '../src/domain/reports/exportExcel.js';
import { averageHours, compareMetrics, inventory, workMetrics } from '../src/domain/reports/indicators.js';
import { buildReport } from '../src/domain/reports/models.js';
import { elapsedHours, eventDay, inRange, presetRange, previousRange, rangeError } from '../src/domain/reports/period.js';

const today = '2026-06-20';
const june = { preset: 'custom', start: '2026-06-01', end: '2026-06-10' };
const singleDay = { preset: 'custom', start: '2026-06-02', end: '2026-06-02' };
const equipment = (id, estado, fields = {}) => ({
  id, estado, codigoPatrimonial: '00000000000' + id, laboratorio: 'Lab Norte', tipoEquipo: 'PC',
  fechaAdquisicion: '2025-01-01', ...fields,
});
const incident = (id, equipoId, fecha, fields = {}) => ({
  id, equipoId, fecha, prioridad: 'Alta', estado: 'Asignada', ...fields,
});
const work = (id, tipoMantenimiento, equipoId, fields = {}) => ({ id, tipoMantenimiento, equipoId, tecnicoId: 't1', ...fields });

function fixture() {
  return {
    equipos: [equipment(1, 'Dañado', { criticidad: 'Crítica' }), equipment(2, 'Disponible'),
      equipment(3, 'Retirado'), equipment(4, 'En mantenimiento', { laboratorio: 'Lab Sur' }),
      equipment(5, 'Disponible', { fechaAdquisicion: '2010-01-01' }), equipment(6, 'Desconocido')],
    incidencias: [
      incident('i1', 1, '2026-06-02T05:00:00Z', { estado: 'Reparada',
        reportante: 'Persona Ejemplo', descripcion: 'Persona Ejemplo; correo prueba@example.invalid; ruido en el ventilador' }),
      incident('i2', 1, '2026-06-03', { prioridad: 'Crítica' }),
      incident('i3', 4, '2026-06-11T04:59:59Z', { estado: 'Reportada' }),
      incident('i4', 4, '2026-06-11T05:00:00Z', { estado: 'Reportada' }),
      incident('i0', 3, '2026-05-31', { estado: 'Cerrada' }),
    ],
    mantenimientos: [
      work('m1', 'Correctivo', 1, { incidenciaId: 'i1', fechaProgramada: '2026-06-02',
        fechaInicio: '2026-06-03T03:00:00Z', fechaFin: '2026-06-03T06:00:00Z', actividades: 'Inspección', resultado: 'Reparado' }),
      work('m2', 'Preventivo', 2, { fechaProgramada: '2026-06-03', tecnicoId: 't2', fechaInicio: '2026-06-03', fechaFin: '2026-06-04' }),
      work('m3', 'Predictivo', 4, { fechaProgramada: '2026-06-05', actividades: 'Revisión; contraseña: valor privado; DNI: 12345678',
        evidenciaPredictiva: { status: 'Umbral alcanzado', assessedOn: '2026-06-04', latest: { indicador: 'Temperatura', valor: 84, umbral: 80, unidad: '°C' } } }),
      work('m4', 'Correctivo', 1, { incidenciaId: 'i2', fechaProgramada: '2026-06-12', fechaInicio: '2026-02-30T12:00:00Z' }),
      work('m5', 'Correctivo', 3, { incidenciaId: 'i0', fechaProgramada: '2026-05-31', fechaFin: '2026-06-02T08:00:00Z' }),
    ],
    tecnicos: [
      { id: 't1', codigo: 'TEC01', estado: 'Activo', nombre: 'Persona Técnica', contrasena: 'secreto de prueba' },
      { id: 't2', codigo: 'TEC02', estado: 'Inactivo' },
    ],
    historial: [{ incidenciaId: 'i1', fecha: '2026-06-04T06:00:00Z', accion: 'Cambió estado a Cerrada' }],
    mediciones: [{ id: 'r1', equipoId: 4, indicador: 'Temperatura bajo carga', componente: 'CPU',
      fecha: '2026-06-19', valor: 85, unidad: '°C', umbral: 80, protocolo: 'Lectura de prueba' }],
  };
}

const setup = () => prepareData(fixture(), today);
const metric = (report, name) => report.kpis.find(row => row.label === name);
const make = (id, range = june, filters = {}, data = setup()) => buildReport(data, id, range, filters,
  { responsible: 'ADM-DEMO', now: new Date('2026-06-20T17:00:00Z') });

test('Lima incluye todo el día final y rechaza fechas imposibles o sin zona', () => {
  assert.equal(eventDay('2026-06-11T04:59:59.999Z'), '2026-06-10');
  assert.equal(inRange(eventDay('2026-06-11T04:59:59.999Z'), june), true);
  assert.equal(inRange(eventDay('2026-06-11T05:00:00Z'), june), false);
  assert.equal(eventDay('2026-06-10T23:00:00-05:00'), '2026-06-10');
  assert.equal(eventDay('2026-02-30T00:00:00Z'), null);
  assert.equal(eventDay('2026-06-01T12:00:00'), null);
  assert.equal(eventDay('2026-06-01T24:00:00Z'), null);
});

test('periodos rápidos y anterior inmediato usan límites inclusivos', () => {
  assert.deepEqual(Object.values(presetRange('week', today)), ['week', '2026-06-14', today]);
  assert.equal(presetRange('recent', today).start, '2026-05-22');
  assert.equal(presetRange('quarter', today).start, '2026-04-01');
  assert.equal(presetRange('year', today).start, '2026-01-01');
  assert.equal(presetRange('today', today).end, today);
  assert.equal(presetRange('month', today).start, '2026-06-01');
  assert.equal(presetRange('lastMonth', '2024-03-07').end, '2024-02-29');
  assert.deepEqual(previousRange(june), { preset: 'custom', start: '2026-05-22', end: '2026-05-31' });
  assert.equal(previousRange(presetRange('all', today)), null);
});

test('la vista y las exportaciones se invalidan en todos los reportes cuando el rango es incorrecto', () => {
  for (const range of [{ ...june, start: june.end, end: june.start }, { ...june, start: '' }, { ...june, end: '2026-02-30' }]) {
    assert.ok(rangeError(range));
    for (const id of Object.keys(reports)) assert.equal(make(id, range), null);
  }
});

test('los seis reportes aplican el mismo rango a los eventos que muestran', () => {
  const dailyIncident = make('incidencias', singleDay);
  assert.equal(metric(dailyIncident, 'Registradas').value, 1);
  assert.equal(metric(dailyIncident, 'Resueltas').value, 1);
  assert.equal(dailyIncident.tables[0].rows.length, 2);
  const dailyEquipment = make('equipos', singleDay);
  assert.equal(metric(dailyEquipment, 'Inventario actual').value, 6);
  assert.equal(dailyEquipment.tables[0].rows.find(row => row[0] === '000000000001')[4], 1);
  assert.equal(metric(make('tecnicos', singleDay), 'Finalizados').value, 1);
  assert.equal(make('laboratorios', singleDay).tables[0].rows.find(row => row[0] === 'Lab Norte')[9], 1);
  assert.deepEqual(make('mantenimientos', singleDay).tables[0].rows.map(row => row[0]), ['m1', 'm5']);
  assert.equal(metric(make('gerencial', singleDay), 'Correctivo · finalizados').value, 1);
  assert.equal(metric(make('gerencial'), 'Correctivo · finalizados').value, 2);
});

test('busca y combina filtros sin aplicar controles ocultos', () => {
  const view = make('incidencias', june, { lab: 'Lab Norte', equipmentType: 'PC', code: '000001', priority: 'Alta',
    technician: 't1', state: 'Reparada', search: 'VENTILADOR' });
  assert.deepEqual(view.tables[0].rows.map(row => row[0]), ['i1']);
  assert.equal(view.charts[0].data.reduce((sum, row) => sum + row.registros, 0), 1);
  assert.equal(view.applied.length, 7);
  assert.equal(make('equipos', june, { priority: 'No existe', state: 'Retirado' }).tables[0].rows.length, 1);
  assert.equal(make('mantenimientos', june, { workType: 'Preventivo', technician: 't2' }).tables[0].rows[0][0], 'm2');
});

test('separación de fechas y muestras válidas de MTTR y cumplimiento', () => {
  const scope = scopeData(setup(), 'mantenimientos', {}, june);
  assert.deepEqual(scope.scheduled.map(row => row.id), ['m1', 'm2', 'm3']);
  assert.deepEqual(scope.started.map(row => row.id), ['m1', 'm2']);
  assert.deepEqual(scope.finished.map(row => row.id), ['m1', 'm2', 'm5']);
  assert.deepEqual(scope.pending.map(row => row.id), ['m3']);
  assert.deepEqual(workMetrics(scope).mttr, { value: 3, sample: 1 });
  assert.deepEqual(averageHours([null, NaN, 3, -1, 1]), { value: 2, sample: 2 });
  assert.equal(workMetrics(scope).onTimeRate, 100);
  assert.equal(workMetrics(scope).onTimeSample, 2);
  assert.equal(elapsedHours('2026-06-01', '2026-06-02'), null);
  assert.equal(elapsedHours('2026-06-03T06:00:00Z', '2026-06-03T03:00:00Z'), null);
});

test('división entre cero, ausencia de mediciones y resolución sin fecha muestran N/D cuando corresponde', () => {
  const source = fixture();
  source.incidencias.push(incident('unknown', 5, '2026-06-01', { estado: 'Cerrada' }));
  const view = make('gerencial', june, {}, prepareData({ ...source, mediciones: null, historial: null }, today));
  assert.equal(metric(view, 'Tasa de resolución de la cohorte').value, null);
  assert.equal(metric(view, 'Cobertura predictiva actual').value, null);
  assert.equal(metric(view, 'Alertas predictivas activas').value, null);
  assert.equal(metric(make('gerencial', june, { lab: 'Sin coincidencias' }), 'Disponibilidad actual').value, null);
  const [zero] = compareMetrics([{ value: 3 }], [{ value: 0 }]);
  assert.deepEqual([zero.difference, zero.relative, zero.trend], [3, null, 'Creciente']);
});

test('las resoluciones anteriores al registro se excluyen y se usa el primer evento documentado', () => {
  const data = fixture();
  data.historial.push({ incidenciaId: 'i1', fecha: '2026-06-01', accion: 'Cambió estado a Cerrada' });
  data.incidencias.push(incident('legacy', 5, null, { estado: 'Cerrada' }));
  const prepared = prepareData(data, today);
  assert.equal(prepared.incidents.find(row => row.id === 'i1').resolved, '2026-06-03');
  assert.equal(metric(make('gerencial', june, {}, prepared), 'Tasa de resolución de la cohorte').value, 100 / 3);
  const historical = make('incidencias', { preset: 'all' }, {}, prepared);
  assert.equal(metric(historical, 'Registradas').value, 5);
  assert.equal(historical.tables[0].rows.find(row => row[0] === 'legacy')[6], null);
  assert.equal(make('gerencial', { ...june, end: '2026-06-21' }).priorPeriod, 'N/D');
});

test('retirados, estados desconocidos, técnicos inactivos y señales de condición conservan su significado', () => {
  const data = setup();
  const inv = inventory(data.equipment, data.predictiveAvailable);
  assert.deepEqual([inv.total, inv.active, inv.damaged, inv.retired, inv.unknown, inv.availability], [6, 4, 1, 1, 1, 50]);
  assert.deepEqual([inv.alerts, inv.coverage], [1, 25]);
  assert.equal(data.equipment.find(row => row.equipmentKey === '3').predictive, 'No aplica (retirado)');
  assert.deepEqual(make('tecnicos', june, { state: 'Inactivo' }).tables[0].rows.map(row => row.slice(0, 2)), [['TEC02', 'Inactivo']]);
  const equipmentReport = make('equipos');
  assert.equal(equipmentReport.tables[1].rows.length, 1);
  assert.equal(equipmentReport.tables[1].rows[0][0], '000000000001');
  assert.ok(make('gerencial').findings.some(row => row.issue === 'Alertas predictivas activas'));
});

test('PDF y Excel de los seis reportes usan el modelo filtrado, preservan códigos y omiten datos personales conocidos', () => {
  for (const id of Object.keys(reports)) {
    const report = make(id, june, { lab: 'Lab Norte' });
    const workbook = buildWorkbook(report);
    const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    const read = XLSX.read(bytes, { type: 'buffer' });
    const summary = XLSX.utils.sheet_to_json(read.Sheets.Resumen, { header: 1 });
    assert.ok(summary.some(row => row[0] === 'Laboratorio' && row[1] === 'Lab Norte'));
    const name = report.tables[0].title === 'Comparación de periodos' ? 'Comparación' : 'Registros 1';
    assert.equal(XLSX.utils.sheet_to_json(read.Sheets[name], { header: 1 }).length, report.tables[0].rows.length + 1);
    const pdf = buildPdf(report);
    const raw = pdf.output();
    assert.ok(pdf.getNumberOfPages() > 0);
    assert.match(raw, /Universidad Nacional de Piura/);
    assert.match(raw, /2026-06-01 al 2026-06-10/);
    assert.match(raw, /Lab Norte/);
    assert.doesNotMatch(JSON.stringify(report) + raw, /Persona Ejemplo|Persona Técnica|example\.invalid|valor privado|12345678|secreto de prueba/);
  }
  const report = make('mantenimientos', june, { lab: 'Lab Sur' });
  assert.match(report.tables[0].rows[0].at(-1), /Umbral alcanzado/);
  assert.match(report.tables[0].rows[0].at(-1), /84 °C/);
  const rows = XLSX.utils.sheet_to_json(buildWorkbook(report).Sheets['Registros 1'], { header: 1 });
  assert.equal(rows[1][2], '000000000004');
});

test('la demostración de Vercel usa datos ficticios y marca las descargas', () => {
  const source = JSON.parse(readFileSync(new URL('../src/data/reportes-demo.json', import.meta.url), 'utf8'));
  assert.doesNotMatch(JSON.stringify(source), /"(?:usuarios|contrasena|contraseña|dni|telefono|correo|usuarioId)"\s*:/u);
  assert.equal(source.equipos.length, 18);
  assert.equal(source.incidencias.length, 49);
  assert.equal(source.mantenimientos.length, 59);
  assert.equal(source.mediciones.length, 25);
  assert.ok(source.equipos.every(row => row.codigoPatrimonial.startsWith('990006')));
  const data = prepareData(source, source.referenceDate);
  const range = presetRange('recent', source.referenceDate);
  for (const id of Object.keys(reports)) {
    const report = buildReport(data, id, range, {}, { demo: true });
    assert.match(report.title, /Demostración/);
    assert.match(report.file, /^UNP_DEMO_/);
    assert.ok(report.tables[0].rows.length);
  }
  const management = buildReport(data, 'gerencial', range, {}, { demo: true });
  assert.equal(metric(management, 'Alertas predictivas activas').value, 2);
  const workbook = buildWorkbook(management);
  const summary = XLSX.utils.sheet_to_json(workbook.Sheets.Resumen, { header: 1 });
  assert.ok(summary.some(row => row[0]?.includes('Datos ficticios de demostración')));
  assert.ok(buildPdf(management).output('arraybuffer').byteLength > 0);
});
