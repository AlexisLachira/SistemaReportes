import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getMediciones, createMedicion } from '../services/api';
import { indicators, limaDate, validateMeasurement, seriesKey, predictiveAssessment, evidenceText } from '../domain/predictive';
import { sameId, userName, equipmentCanBeScheduled } from '../domain/maintenance';

const initial = () => ({ indicador: 'Temperatura bajo carga', componente: '', protocolo: '', valor: '', umbral: '', fecha: limaDate() });
export default function PredictiveAssessment({ equipment, user, incidents }) {
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    getMediciones().then(data => { if (alive) setRows(data.filter(m => sameId(m.equipoId,equipment.id))); })
      .catch(err => { if (alive) setError(err.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [equipment.id]);
  const assessment = predictiveAssessment(equipment,rows);
  const canWrite = ['administrador','tecnico'].includes(user?.rol) && equipment.estado !== 'Retirado';
  const change = e => setForm(prev => ({ ...prev, [e.target.name]: e.target.value }));
  const save = async e => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      if (!canWrite) throw new Error('No puede registrar mediciones de este equipo.');
      const data = validateMeasurement(form);
      const current = (await getMediciones()).filter(m => sameId(m.equipoId,equipment.id));
      if (current.some(m => seriesKey(m) === seriesKey(data) && m.fecha === data.fecha)) throw new Error('Ya existe una medición de esa serie para la fecha indicada.');
      const saved = await createMedicion({ ...data, equipoId: equipment.id, registradoPor: userName(user), usuarioId: user.id, creadoEn: new Date().toISOString() });
      setRows([...current,saved]); setForm(prev => ({ ...prev, valor: '', fecha: limaDate() }));
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return <section className="card shadow-sm border-0 mb-4"><div className="card-body">
    <h2 className="h5 text-primary">Evaluación predictiva</h2>
    <p className="small text-muted">Proyección lineal de mediciones comparables. Requiere al menos tres fechas distintas en 90 días; genera alertas si estima alcanzar el umbral en 30 días o menos. No predice una fecha cierta de falla. El umbral debe justificarse según el fabricante o criterio técnico.</p>
    {error && <div className="alert alert-warning" role="alert">{error}</div>}
    {loading ? <p role="status">Cargando mediciones...</p> : <p><strong>Evaluación general:</strong> {assessment.status}</p>}
    {canWrite && <form className="row g-2 mb-4" onSubmit={save}>
      <div className="col-md-4"><label className="form-label w-100">Indicador<select name="indicador" className="form-select" value={form.indicador} onChange={e => setForm(prev => ({...prev, indicador:e.target.value, valor:'', umbral:''}))}>{Object.keys(indicators).map(k => <option key={k}>{k}</option>)}</select></label></div>
      <div className="col-md-4"><label className="form-label w-100">Componente (identificación)<input required name="componente" className="form-control" value={form.componente} onChange={change} placeholder="Ej. CPU o SSD 1" /></label></div>
      <div className="col-md-4"><label className="form-label w-100">Fecha<input required type="date" name="fecha" max={limaDate()} className="form-control" value={form.fecha} onChange={change} /></label></div>
      <div className="col-md-6"><label className="form-label w-100">Protocolo / condiciones y fuente del umbral<input required name="protocolo" className="form-control" value={form.protocolo} onChange={change} placeholder="Misma carga, herramienta, entorno y referencia técnica" /></label></div>
      <div className="col-md-3"><label className="form-label w-100">Valor ({indicators[form.indicador].unit})<input required type="number" step="any" name="valor" className="form-control" value={form.valor} onChange={change} /></label></div>
      <div className="col-md-3"><label className="form-label w-100">Umbral ({indicators[form.indicador].unit})<input required type="number" step="any" name="umbral" className="form-control" value={form.umbral} onChange={change} /></label></div>
      <div><button className="btn btn-primary" disabled={loading || busy}>Registrar medición</button></div>
    </form>}
    {assessment.series.map(s => <article className="border rounded p-3 mb-2" key={s.key}>
      <strong>{s.latest?.indicador} — {s.latest?.componente}</strong><span className="badge bg-secondary ms-2">{s.status}</span>
      <p className="small mb-1">{evidenceText(s)}</p>
      {user?.rol === 'administrador' && ['Umbral alcanzado','Intervención recomendada'].includes(s.status) && equipmentCanBeScheduled(equipment,incidents) && <Link className="btn btn-sm btn-outline-primary" to={'/mantenimientos?'+new URLSearchParams({equipoId: String(equipment.id), tipo:'Predictivo', evidencia:evidenceText(s)}).toString()}>Programar predictivo</Link>}
    </article>)}
    {rows.length > 0 && <div className="table-responsive"><table className="table table-sm"><thead><tr><th>Fecha</th><th>Componente / indicador</th><th>Valor</th><th>Umbral</th><th>Protocolo</th><th>Registró</th></tr></thead><tbody>{[...rows].sort((a,b)=>String(b.fecha).localeCompare(String(a.fecha))).map(m=><tr key={m.id}><td>{m.fecha}</td><td>{m.componente} / {m.indicador}</td><td>{m.valor} {indicators[m.indicador]?.unit}</td><td>{m.umbral}</td><td>{m.protocolo}</td><td>{m.registradoPor}</td></tr>)}</tbody></table></div>}
  </div></section>;
}
