import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  assessSeries,
  predictiveAssessment,
  validateMeasurement,
  canRecordPredictiveMeasurement,
  evidenceText,
  limaDate
} from '../src/domain/predictive.js';
import { preventiveSchedule, addMonths } from '../src/domain/maintenance.js';

const base = {
  equipoId: '1',
  indicador: 'Temperatura bajo carga',
  componente: 'CPU',
  protocolo: 'Carga fija',
  referenciaTecnica: 'Datasheet fabricante Tjunction 100 C',
  umbral: 85
};
const m = (fecha, valor, extra = {}) => ({ ...base, fecha, valor, ...extra });
const today = '2026-12-06';
const series = [m('2026-11-15', 60), m('2026-11-22', 65), m('2026-12-06', 75)];

test('regresión lineal con intervalos irregulares: pendiente, intercepto, R² y alerta a 14 días', () => {
  const result = assessSeries(series, today);
  assert.equal(result.status, 'Intervención recomendada');
  assert.equal(result.days, 14);
  assert.ok(Math.abs(result.slope - 5 / 7) < 1e-10);
  assert.ok(Math.abs(result.intercept - 60) < 1e-10);
  assert.ok(Math.abs(result.r2 - 1) < 1e-10);
  assert.equal(result.usedMeasurements.length, 3);
});

test('descuenta días transcurridos desde la última medición y respeta horizonte máximo de 90 días', () => {
  // Pendiente = 1/día, último valor = 60 en 2026-11-26 (hace 10 días), umbral = 85 -> T desde última = 25 días, restante = 15 días
  const shifted = [m('2026-11-16', 50), m('2026-11-21', 55), m('2026-11-26', 60)];
  const res = assessSeries(shifted, today);
  assert.equal(res.age, 10);
  assert.equal(res.days, 15);
  assert.equal(res.status, 'Intervención recomendada');

  // Proyección > 90 días desde la última medición: no extrapola más allá del horizonte
  const slow = [m('2026-11-01', 40), m('2026-11-15', 41), m('2026-12-06', 42)];
  const far = assessSeries(slow, today);
  assert.equal(far.status, 'Sin alerta inmediata');
  assert.equal(far.days, null);
});

test('tendencias decrecientes, constantes y no concluyentes', () => {
  // Decreciente (mejora)
  const decreasing = [m('2026-11-15', 75), m('2026-11-22', 70), m('2026-12-06', 60)];
  const dec = assessSeries(decreasing, today);
  assert.ok(dec.slope < 0);
  assert.equal(dec.status, 'Sin alerta inmediata');
  assert.equal(dec.days, null);

  // Constante
  const constant = series.map(x => ({ ...x, valor: 60 }));
  const cst = assessSeries(constant, today);
  assert.equal(cst.slope, 0);
  assert.equal(cst.r2, null);
  assert.equal(cst.status, 'Sin alerta inmediata');

  // No concluyente (R² < 0.5)
  const noisy = [
    m('2026-11-01', 55),
    m('2026-11-10', 80),
    m('2026-11-20', 56),
    m('2026-12-06', 65)
  ];
  const ncl = assessSeries(noisy, today);
  assert.ok(ncl.r2 < 0.5);
  assert.equal(ncl.status, 'Tendencia no concluyente');
  assert.equal(ncl.days, null);
});

test('mediciones insuficientes, duplicadas de fecha o fuera de ventana de 90 días', () => {
  assert.equal(assessSeries([], today).status, 'Sin evaluación');
  assert.equal(assessSeries(series.slice(0, 2), today).status, 'Datos insuficientes');
  assert.equal(assessSeries([series[0], series[1], series[1]], today).status, 'Datos insuficientes');

  // Mediciones más antiguas que 90 días no entran en la regresión aunque la última sea reciente
  const oldWindow = [m('2026-08-01', 50), m('2026-08-15', 55), m('2026-12-06', 65)];
  assert.equal(assessSeries(oldWindow, today).status, 'Datos insuficientes');
});

test('umbral alcanzado, mediciones desactualizadas y equipos retirados', () => {
  assert.equal(assessSeries([m(today, 85)], today).status, 'Umbral alcanzado');
  assert.equal(assessSeries([m(today, 90)], today).days, 0);
  assert.equal(assessSeries(series, '2027-02-01').status, 'Medición desactualizada');
  assert.equal(predictiveAssessment({ id: 1, estado: 'Retirado' }, series, today).status, 'No aplica (retirado)');
});

test('separación de series por equipo, componente, indicador, protocolo y umbral', () => {
  const rows = [
    series[0],
    { ...series[1], componente: 'GPU' },
    { ...series[1], protocolo: 'Reposo' },
    { ...series[2], umbral: 90 },
    { ...series[2], indicador: 'Desgaste SSD', unidad: '%', umbral: 80 },
    { ...series[2], equipoId: '2' }
  ];
  const result = predictiveAssessment({ id: 1, estado: 'Disponible' }, rows, today);
  assert.equal(assessSeries([...series.slice(0, 2), { ...series[2], componente: 'CPU secundaria' }], today).days, null);
  assert.equal(result.series.length, 5);
  assert.equal(result.status, 'Datos insuficientes');
});

test('validación de mediciones inválidas y zona horaria de Perú', () => {
  assert.throws(() => validateMeasurement(m('2026-02-30', 60), today));
  assert.throws(() => validateMeasurement(m('2026-12-07', 60), today));
  assert.throws(() => validateMeasurement(m(today, ''), today));
  assert.throws(() => validateMeasurement(m(today, 200), today));
  assert.throws(() => validateMeasurement(m(today, 60, { componente: '   ' }), today));
  assert.throws(() => validateMeasurement(m(today, 60, { protocolo: '' }), today));
  assert.throws(() => validateMeasurement(m(today, 60, { unidad: '%' }), today));
  assert.throws(() => validateMeasurement(
    { ...base, indicador: 'Sectores pendientes HDD', valor: 1.5, umbral: 10, fecha: today },
    today
  ));
  const validHdd = validateMeasurement(
    { ...base, indicador: 'Sectores pendientes HDD', valor: 3, umbral: 10, fecha: today },
    today
  );
  assert.equal(validHdd.unidad, 'sectores');
  assert.equal(limaDate(new Date('2026-12-07T02:00:00Z')), today);
  assert.match(evidenceText(assessSeries(series, today)), /no representa una fecha exacta/);
});

test('permisos de usuarios para registro de mediciones predictivas', () => {
  const eq = { id: '1', codigoPatrimonial: '740899504221', estado: 'Disponible' };
  const retired = { ...eq, estado: 'Retirado' };
  const admin = { id: 'admin', rol: 'administrador' };
  const student = { id: '202300001', rol: 'alumno' };
  const tech = { id: 'TEC001', rol: 'tecnico', estado: 'Activo' };
  const otherTech = { id: 'TEC002', rol: 'tecnico', estado: 'Activo' };
  const inactiveTech = { id: 'TEC003', rol: 'tecnico', estado: 'Inactivo' };
  const mants = [{ id: 'm1', equipoId: '1', tecnicoId: 'TEC001' }];

  assert.equal(canRecordPredictiveMeasurement(eq, admin, mants), true);
  assert.equal(canRecordPredictiveMeasurement(retired, admin, mants), false);
  assert.equal(canRecordPredictiveMeasurement(eq, student, mants), false);
  assert.equal(canRecordPredictiveMeasurement(eq, tech, mants), true);
  assert.equal(canRecordPredictiveMeasurement(eq, tech), false);
  assert.equal(canRecordPredictiveMeasurement(eq, otherTech, mants), false);
  assert.equal(canRecordPredictiveMeasurement(eq, inactiveTech, mants), false);
});

test('cálculo preventivo, vencidos, programación posterior y compatibilidad con correctivo/predictivo', () => {
  const equipment = { id: 1, estado: 'Disponible', fechaAdquisicion: '2025-06-01' };

  // Fallback a fecha de adquisición + 6 meses predeterminados -> 2025-12-01 (vencido en 2026-12-06)
  const fromAcquisition = preventiveSchedule(equipment, [], [], today);
  assert.equal(fromAcquisition.due, '2025-12-01');
  assert.equal(fromAcquisition.complianceLabel, 'Preventivo vencido');

  // Frecuencia configurable desde el equipo cuando no hay preventivo previo
  const customFreqEq = { ...equipment, fechaAdquisicion: '2026-06-01', frecuenciaPreventivoMeses: 12 };
  const customTrack = preventiveSchedule(customFreqEq, [], [], today);
  assert.equal(customTrack.due, '2027-06-01');
  assert.equal(customTrack.complianceLabel, 'Preventivo al día');

  // Un correctivo o predictivo posterior no reinicia el calendario preventivo
  const prevDone = { equipoId: 1, tipoMantenimiento: 'Preventivo', fechaFin: '2026-06-01', frecuenciaMeses: 6 };
  const corrDone = { equipoId: 1, tipoMantenimiento: 'Correctivo', fechaFin: '2026-11-20' };
  const predDone = { equipoId: 1, tipoMantenimiento: 'Predictivo', fechaFin: '2026-11-25' };
  const planned = { equipoId: 1, tipoMantenimiento: 'Preventivo', fechaProgramada: '2026-12-15' };
  const tracking = preventiveSchedule(equipment, [prevDone, corrDone, predDone, planned], [], today);
  assert.equal(tracking.due, '2026-12-01');
  assert.equal(tracking.dueDays, -5);
  assert.equal(tracking.complianceLabel, 'Preventivo vencido');
  assert.equal(tracking.scheduled, '2026-12-15');
  assert.equal(tracking.label, 'Preventivo programado');

  // Próximo (entre 0 y 30 días restantes) y al día (> 30 días)
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  const upcoming = preventiveSchedule(equipment, [{ equipoId: 1, tipoMantenimiento: 'Preventivo', fechaFin: '2026-06-20', frecuenciaMeses: 6 }], [], today);
  assert.equal(upcoming.due, '2026-12-20');
  assert.equal(upcoming.dueDays, 14);
  assert.equal(upcoming.complianceLabel, 'Preventivo próximo');

  // Retirado
  assert.equal(preventiveSchedule({ ...equipment, estado: 'Retirado' }, [prevDone], [], today).complianceLabel, 'No aplica (retirado)');
});

test('persistencia de medicionesPredictivas, migración no destructiva e integridad en JSON Server', async () => {
  const original = await readFile('src/data/db.json', 'utf8');
  // Isolated fictional fixture deliberately omitting medicionesPredictivas.
  const fixture = {
    usuarios: [
      { id: 'fixture-admin', nombre: 'Administrador ficticio', rol: 'administrador' },
      { id: 'fixture-alumno', nombre: 'Alumno ficticio', rol: 'alumno' }
    ],
    tecnicos: [{ id: 'fixture-tec', nombre: 'Técnico ficticio', rol: 'tecnico', estado: 'Activo' }],
    equipos: [{ id: 'fixture-equipo', codigoPatrimonial: 'FICTICIO-001', estado: 'Disponible' }],
    incidencias: [],
    mantenimientos: [],
    historialIncidencias: []
  };
  const legacyCount = fixture.equipos.length;

  const dir = await mkdtemp(join(tmpdir(), 'unp-pred-'));
  const db = join(dir, 'db.json');
  await writeFile(db, JSON.stringify(fixture));
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(r => socket.close(r));
  globalThis.__API_URL__ = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['dev-server.mjs', db], {
    cwd: resolve('backend'),
    env: { ...process.env, NODE_ENV: 'production', PORT: String(port) },
    stdio: 'pipe',
    windowsHide: true
  });

  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try { ready = (await fetch(`${globalThis.__API_URL__}/medicionesPredictivas`)).ok; } catch {}
      if (ready || server.exitCode !== null) break;
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(ready);

    const api = await import('../src/services/api.js');
    const flow = await import('../src/services/workflow.js');
    const equipos = await api.getEquipos();
    assert.equal(equipos.length, legacyCount);

    const newEq = await api.createEquipo({
      codigoPatrimonial: '999900001111',
      tipoEquipo: 'PC',
      marca: 'Dell',
      modelo: 'OptiPlex',
      laboratorio: 'Laboratorio 1',
      estado: 'Disponible',
      fechaAdquisicion: '2025-01-10'
    });
    const admin = fixture.usuarios.find(u => u.rol === 'administrador');
    const tech = fixture.tecnicos.find(t => t.estado === 'Activo');

    const date = daysAgo => {
      const now = Date.parse(limaDate() + 'T00:00:00Z');
      return new Date(now - daysAgo * 86400000).toISOString().slice(0, 10);
    };
    const measurement = {
      ...m(date(20), 60),
      equipoId: newEq.id,
      registradoPor: 'Nombre que no debe aceptarse',
      usuarioId: admin.id
    };
    const student = fixture.usuarios.find(u => u.rol === 'alumno');
    await assert.rejects(api.createMedicion({ ...measurement, equipoId: 'inexistente' }), /Equipo no encontrado/);
    await assert.rejects(api.createMedicion({ ...measurement, usuarioId: student.id }), /autorización/);
    await assert.rejects(api.createMedicion({ ...measurement, usuarioId: tech.id }), /autorización/);
    await assert.rejects(api.createMedicion({ ...measurement, referenciaTecnica: '' }), /referencia técnica/);
    await assert.rejects(api.createMedicion({ ...measurement, valor: true }), /rango/);

    const concurrent = await Promise.allSettled([api.createMedicion(measurement), api.createMedicion(measurement)]);
    assert.equal(concurrent.filter(result => result.status === 'fulfilled').length, 1);
    assert.match(concurrent.find(result => result.status === 'rejected').reason.message, /Ya existe/);
    const saved = concurrent.find(result => result.status === 'fulfilled').value;
    assert.equal(saved.registradoPor, admin.nombre);
    await api.createMedicion({ ...measurement, fecha: date(10), valor: 70 });
    const latest = await api.createMedicion({ ...measurement, fecha: date(0), valor: 80 });

    const disk = JSON.parse(await readFile(db, 'utf8'));
    assert.deepEqual(disk.medicionesPredictivas.map(row => row.valor), [60, 70, 80]);
    assert.deepEqual(disk.usuarios, fixture.usuarios);
    assert.deepEqual(disk.tecnicos, fixture.tecnicos);
    await assert.rejects(api.deleteEquipo(newEq.id), /mediciones predictivas/);
    const deleted = await fetch(globalThis.__API_URL__ + '/equipos/' + newEq.id, { method: 'DELETE' });
    assert.equal(deleted.status, 409);

    const plan = {
      equipoId: newEq.id,
      tecnicoId: tech.id,
      tipoMantenimiento: 'Predictivo',
      fechaProgramada: limaDate(),
      actividades: 'Inspección del sistema de refrigeración',
      evidenciaCondicion: 'Texto que debe sustituirse por el cálculo',
      medicionId: latest.id
    };
    await assert.rejects(flow.scheduleMaintenance({ ...plan, equipoId: equipos[0].id }, admin), /no pertenece a este equipo/);
    const mant = await flow.scheduleMaintenance(plan, admin);
    assert.equal(mant.evidenciaPredictiva.days, 5);
    assert.equal(mant.evidenciaPredictiva.r2, 1);
    assert.deepEqual(mant.evidenciaPredictiva.usedMeasurements.map(row => row.valor), [60, 70, 80]);
    assert.match(mant.evidenciaCondicion, /Intervención recomendada/);
    await api.createMedicion({ ...measurement, usuarioId: tech.id, componente: 'CPU secundaria' });
    assert.equal(mant.tipoMantenimiento, 'Predictivo');
    assert.equal((await api.getEquipoById(newEq.id)).estado, 'Disponible');
    assert.equal(await readFile('src/data/db.json', 'utf8'), original, 'La base real no debe cambiar');
  } finally {
    if (server.exitCode === null) {
      server.kill();
      await once(server, 'exit');
    }
    await rm(dir, { recursive: true, force: true });
  }
});
