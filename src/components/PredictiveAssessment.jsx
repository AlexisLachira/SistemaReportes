import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getMediciones, createMedicion } from '../services/api';
import {
  indicators,
  limaDate,
  validateMeasurement,
  seriesKey,
  predictiveAssessment,
  canRecordPredictiveMeasurement,
  predictiveStatusBadge,
  evidenceText
} from '../domain/predictive';
import { sameId, userName, equipmentCanBeScheduled } from '../domain/maintenance';

const initial = () => ({
  indicador: 'Temperatura bajo carga',
  componente: '',
  protocolo: '',
  referenciaTecnica: '',
  valor: '',
  umbral: '',
  fecha: limaDate()
});

export default function PredictiveAssessment({ equipment, user, incidents, maintenances = [] }) {
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    getMediciones()
      .then(data => {
        if (alive) setRows(data.filter(m => sameId(m.equipoId, equipment.id)));
      })
      .catch(err => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [equipment.id]);

  const assessment = predictiveAssessment(equipment, rows);
  const canWrite = canRecordPredictiveMeasurement(equipment, user, maintenances, incidents);
  const selectedSpec = indicators[form.indicador];

  const change = e => setForm(prev => ({ ...prev, [e.target.name]: e.target.value }));

  const save = async e => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (!canWrite) throw new Error('No tiene autorización para registrar mediciones de este equipo.');
      if (!form.referenciaTecnica.trim()) throw new Error('Indique la referencia técnica que justifica el umbral.');
      const data = validateMeasurement({ ...form, unidad: selectedSpec.unit });
      const current = (await getMediciones()).filter(m => sameId(m.equipoId, equipment.id));
      if (current.some(m => seriesKey(m) === seriesKey(data) && m.fecha === data.fecha)) {
        throw new Error('Ya existe una medición de esa serie para la fecha indicada.');
      }
      const saved = await createMedicion({
        ...data,
        equipoId: equipment.id,
        registradoPor: userName(user),
        usuarioId: user.id,
        creadoEn: new Date().toISOString()
      });
      setRows([...current, saved]);
      setForm(prev => ({ ...prev, valor: '', fecha: limaDate() }));
      setNotice('Medición predictiva registrada correctamente.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card shadow-sm border-0 mb-4">
      <div className="card-body">
        <div className="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-2">
          <div>
            <h2 className="h5 text-primary mb-1">Evaluación predictiva</h2>
            <p className="small text-muted mb-0">
              Regresión lineal simple por mínimos cuadrados (y = a + bx) sobre mediciones comparables.
              Parámetros académicos iniciales: mínimo 3 fechas distintas en 90 días, antigüedad máxima de 30 días,
              R² mínimo de 0.50, horizonte máximo de 90 días y alerta anticipada de 30 días.
            </p>
          </div>
          {!loading && (
            <span className={`badge ${predictiveStatusBadge(assessment.status)}`}>
              {assessment.status}
            </span>
          )}
        </div>

        <div className="alert alert-light border small py-2 mb-3">
          <strong>Alcance del modelo:</strong> Este cálculo estima el posible alcance de un umbral técnico de condición
          según la tendencia observada; no representa una fecha exacta ni una probabilidad validada de falla.
        </div>

        {error && <div className="alert alert-warning" role="alert">{error}</div>}
        {notice && <div className="alert alert-success" role="status">{notice}</div>}
        {loading && <p role="status">Cargando mediciones...</p>}

        {canWrite && (
          <form className="row g-2 mb-4" onSubmit={save}>
            <div className="col-md-4">
              <label className="form-label w-100 small fw-semibold">
                Indicador medido
                <select
                  name="indicador"
                  className="form-select form-select-sm"
                  value={form.indicador}
                  onChange={e => setForm(prev => ({ ...prev, indicador: e.target.value, valor: '', umbral: '' }))}
                >
                  {Object.entries(indicators).map(([key, spec]) => (
                    <option key={key} value={key}>{spec.label} ({spec.unit})</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="col-md-3">
              <label className="form-label w-100 small fw-semibold">
                Componente evaluado
                <input
                  required
                  name="componente"
                  className="form-control form-control-sm"
                  value={form.componente}
                  onChange={change}
                  placeholder="Ej. CPU, SSD 1, HDD 1"
                />
              </label>
            </div>
            <div className="col-md-2">
              <label className="form-label w-100 small fw-semibold">
                Fecha
                <input
                  required
                  type="date"
                  name="fecha"
                  max={limaDate()}
                  className="form-control form-control-sm"
                  value={form.fecha}
                  onChange={change}
                />
              </label>
            </div>
            <div className="col-md-3">
              <label className="form-label w-100 small fw-semibold">
                Responsable
                <input
                  readOnly
                  className="form-control form-control-sm bg-light"
                  value={userName(user)}
                />
              </label>
            </div>
            <div className="col-md-3">
              <label className="form-label w-100 small fw-semibold">
                Valor ({selectedSpec.unit})
                <input
                  required
                  type="number"
                  step={selectedSpec.integerOnly ? '1' : 'any'}
                  min={selectedSpec.min}
                  max={selectedSpec.max}
                  name="valor"
                  className="form-control form-control-sm"
                  value={form.valor}
                  onChange={change}
                />
              </label>
            </div>
            <div className="col-md-3">
              <label className="form-label w-100 small fw-semibold">
                Umbral ({selectedSpec.unit})
                <input
                  required
                  type="number"
                  step={selectedSpec.integerOnly ? '1' : 'any'}
                  min={selectedSpec.min}
                  max={selectedSpec.max}
                  name="umbral"
                  className="form-control form-control-sm"
                  value={form.umbral}
                  onChange={change}
                />
              </label>
            </div>
            <div className="col-md-6">
              <label className="form-label w-100 small fw-semibold">
                Condiciones y protocolo de medición
                <input
                  required
                  name="protocolo"
                  className="form-control form-control-sm"
                  value={form.protocolo}
                  onChange={change}
                  placeholder="Ej. Estrés CPU 10 min, misma herramienta y ambiente"
                />
              </label>
            </div>
            <div className="col-12">
              <label className="form-label w-100 small fw-semibold">
                Referencia técnica que justifica el umbral
                <input
                  required
                  name="referenciaTecnica"
                  className="form-control form-control-sm"
                  value={form.referenciaTecnica}
                  onChange={change}
                  placeholder="Ej. Especificación térmica Intel Tjunction 100°C / Datasheet fabricante SSD TBW"
                />
              </label>
            </div>
            <div>
              <button className="btn btn-primary btn-sm" disabled={loading || busy}>
                Registrar medición
              </button>
            </div>
          </form>
        )}

        {assessment.series.map(s => {
          const unit = indicators[s.latest?.indicador]?.unit || s.latest?.unidad || '';
          return (
            <article className="border rounded p-3 mb-3 bg-light" key={s.key}>
              <div className="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-2">
                <div>
                  <strong>{s.latest?.indicador} — {s.latest?.componente}</strong>
                  <span className={`badge ms-2 ${predictiveStatusBadge(s.status)}`}>{s.status}</span>
                </div>
                {user?.rol === 'administrador' &&
                  ['Umbral alcanzado', 'Intervención recomendada'].includes(s.status) &&
                  equipmentCanBeScheduled(equipment, incidents) && (
                    <Link
                      className="btn btn-sm btn-outline-primary"
                      to={`/mantenimientos?${new URLSearchParams({
                        equipoId: String(equipment.id),
                        tipo: 'Predictivo',
                        evidencia: evidenceText(s)
                      }).toString()}`}
                    >
                      Programar predictivo
                    </Link>
                  )}
              </div>

              <div className="row g-2 small mb-2">
                <div className="col-sm-6 col-lg-3">
                  <span className="text-muted d-block">Último valor / Umbral</span>
                  <strong>{s.latest?.valor} {unit}</strong> / {s.latest?.umbral} {unit}
                </div>
                <div className="col-sm-6 col-lg-3">
                  <span className="text-muted d-block">Pendiente diaria (b) / Intercepto (a)</span>
                  <strong>{s.slope !== null ? `${s.slope.toFixed(3)} ${unit}/día` : 'No estimable'}</strong>
                  {s.intercept !== null && <span className="text-muted"> (a = {s.intercept.toFixed(2)})</span>}
                </div>
                <div className="col-sm-6 col-lg-3">
                  <span className="text-muted d-block">Ajuste R² / Mediciones (90d)</span>
                  <strong>{s.r2 !== null ? s.r2.toFixed(2) : 'No estimable'}</strong> · {s.count} reg.
                </div>
                <div className="col-sm-6 col-lg-3">
                  <span className="text-muted d-block">Tiempo estimado al umbral</span>
                  <strong>{s.days !== null ? `${s.days} día(s)` : 'No estimable'}</strong>
                </div>
              </div>

              <div className="small text-muted mb-1">
                <strong>Protocolo:</strong> {s.latest?.protocolo}
                {s.latest?.referenciaTecnica && <> · <strong>Referencia técnica:</strong> {s.latest.referenciaTecnica}</>}
              </div>

              {s.usedMeasurements?.length > 0 && (
                <div className="small text-muted">
                  <strong>Mediciones utilizadas:</strong>{' '}
                  {s.usedMeasurements.map(u => `${u.fecha}: ${u.valor} ${unit}`).join(' | ')}
                </div>
              )}
            </article>
          );
        })}

        {rows.length > 0 && (
          <div className="table-responsive mt-3">
            <table className="table table-sm align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th>Fecha</th>
                  <th>Componente / Indicador</th>
                  <th>Valor</th>
                  <th>Umbral</th>
                  <th>Protocolo y referencia</th>
                  <th>Registró</th>
                </tr>
              </thead>
              <tbody>
                {[...rows]
                  .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))
                  .map(m => (
                    <tr key={m.id}>
                      <td>{m.fecha}</td>
                      <td>{m.componente} / {m.indicador}</td>
                      <td>{m.valor} {indicators[m.indicador]?.unit || m.unidad}</td>
                      <td>{m.umbral} {indicators[m.indicador]?.unit || m.unidad}</td>
                      <td>
                        <div className="small">{m.protocolo}</div>
                        {m.referenciaTecnica && <small className="text-muted">Ref: {m.referenciaTecnica}</small>}
                      </td>
                      <td>{m.registradoPor}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
