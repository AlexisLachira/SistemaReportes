import test from 'node:test';
import assert from 'node:assert/strict';
import { assessSeries, predictiveAssessment, validateMeasurement, limaDate } from '../src/domain/predictive.js';
import { preventiveSchedule } from '../src/domain/maintenance.js';

const base = { equipoId:'1', indicador:'Temperatura bajo carga', componente:'CPU', protocolo:'Carga fija', umbral:85 };
const m = (fecha,valor,extra={}) => ({...base,fecha,valor,...extra});
const today='2026-12-06';
const series=[m('2026-11-15',60),m('2026-11-22',65),m('2026-12-06',75)];
test('regresión con intervalos irregulares: alerta a 14 días',()=>{
  const result=assessSeries(series,today);
  assert.equal(result.status,'Intervención recomendada');
  assert.equal(result.days,14);
  assert.ok(Math.abs(result.slope-5/7)<1e-10);
});
test('sin datos, dos fechas o repetición de fecha no inventan pronóstico',()=>{
  assert.equal(assessSeries([],today).status,'Sin evaluación');
  assert.equal(assessSeries(series.slice(0,2),today).status,'Datos insuficientes');
  assert.equal(assessSeries([series[0],series[1],series[1]],today).status,'Datos insuficientes');
});
test('umbral actual, datos antiguos, tendencia estable',()=>{
  assert.equal(assessSeries([m(today,85)],today).status,'Umbral alcanzado');
  assert.equal(assessSeries(series,'2027-02-01').status,'Medición desactualizada');
  assert.equal(assessSeries(series.map(x=>({...x,valor:60})),today).status,'Sin alerta inmediata');
});
test('series no mezclan protocolos, equipos ni umbrales',()=>{
  const rows=[series[0],{...series[1],protocolo:'Reposo'},{...series[2],umbral:90},{...series[2],equipoId:'2'}];
  const result=predictiveAssessment({id:1,estado:'Disponible'},rows,today);
  assert.equal(result.series.length,3);
  assert.equal(result.status,'Datos insuficientes');
  assert.equal(predictiveAssessment({id:1,estado:'Retirado'},rows,today).status,'No aplica (retirado)');
});
test('validación de valores y fechas; zona peruana',()=>{
  assert.throws(()=>validateMeasurement(m('2026-02-30',60),today));
  assert.throws(()=>validateMeasurement(m('2026-12-07',60),today));
  assert.throws(()=>validateMeasurement(m(today,''),today));
  assert.throws(()=>validateMeasurement(m(today,200),today));
  assert.equal(limaDate(new Date('2026-12-07T02:00:00Z')),today);
});
test('una cita posterior no oculta incumplimiento preventivo',()=>{
  const equipment={id:1,estado:'Disponible',fechaAdquisicion:'2025-06-01'};
  const tracking=preventiveSchedule(equipment,[
    {equipoId:1,tipoMantenimiento:'Preventivo',fechaFin:'2026-06-01',frecuenciaMeses:6},
    {equipoId:1,tipoMantenimiento:'Preventivo',fechaProgramada:'2026-12-15'}
  ],[],today);
  assert.equal(tracking.due,'2026-12-01');
  assert.equal(tracking.dueDays,-5);
  assert.equal(tracking.complianceLabel,'Preventivo vencido');
  assert.equal(tracking.scheduled,'2026-12-15');
  assert.equal(tracking.label,'Preventivo programado');
});
