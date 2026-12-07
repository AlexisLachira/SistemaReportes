import { useContext, useEffect, useMemo, useState } from 'react';
import { AuthContext } from '../auth/AuthContext';
import ReportFilters from '../components/reports/ReportFilters.jsx';
import ReportView from '../components/reports/ReportView.jsx';
import { limaDate } from '../domain/maintenance.js';
import { filterOptions, prepareData, reports } from '../domain/reports/data.js';
import { buildReport } from '../domain/reports/models.js';
import { presetRange, rangeError } from '../domain/reports/period.js';
import { getEquipos, getHistorial, getIncidents, getMantenimientos, getMediciones, getTecnicos } from '../services/api';

const optional = source => source().catch(() => null);

async function fetchReports() {
  const [equipos, incidencias, mantenimientos, tecnicos, historial, mediciones] = await Promise.all([
    getEquipos(), getIncidents(), getMantenimientos(), getTecnicos(), optional(getHistorial), optional(getMediciones),
  ]);
  if (![equipos, incidencias, mantenimientos, tecnicos].every(Array.isArray)) throw new Error('Datos incompletos');
  return { equipos, incidencias, mantenimientos, tecnicos,
    historial: Array.isArray(historial) ? historial : null, mediciones: Array.isArray(mediciones) ? mediciones : null };
}

export default function Reports() {
  const { user } = useContext(AuthContext);
  const [tab, setTab] = useState('incidencias');
  const [range, setRange] = useState(() => presetRange('all', limaDate()));
  const [filtersByTab, setFiltersByTab] = useState({});
  const [reload, setReload] = useState(0);
  const [source, setSource] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [exporting, setExporting] = useState('');
  const [exportError, setExportError] = useState(false);
  const today = limaDate();
  const filters = filtersByTab[tab];
  const error = rangeError(range);
  const responsible = user?.codigo || 'Administrador';

  useEffect(() => {
    let current = true;
    fetchReports().then(
      value => { if (current) setSource(value); },
      () => { if (current) setLoadError(true); },
    );
    return () => { current = false; };
  }, [reload]);

  const data = useMemo(() => source ? prepareData(source, today) : null, [source, today]);
  const report = useMemo(() => data ? buildReport(data, tab, range, filters, { responsible }) : null, [data, tab, range, filters, responsible]);

  async function download(format) {
    if (!report || exporting) return;
    setExporting(format);
    setExportError(false);
    try {
      if (format === 'PDF') {
        const { downloadPdf } = await import('../domain/reports/exportPdf.js');
        downloadPdf(report);
      } else {
        const { downloadExcel } = await import('../domain/reports/exportExcel.js');
        downloadExcel(report);
      }
    } catch {
      setExportError(true);
    } finally {
      setExporting('');
    }
  }

  return (
    <div className="pb-4">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-3">
        <h1 className="h3 mb-0">Centro de reportes</h1>
        {data && <div className="d-flex gap-2">
          {['PDF', 'Excel'].map(format => (
            <button type="button" key={format} className={'btn btn-sm ' + (format === 'PDF' ? 'btn-primary' : 'btn-outline-success')}
              onClick={() => download(format)} disabled={!report || Boolean(exporting)}>
              {exporting === format ? 'Generando ' + format + '…' : 'Descargar ' + format}
            </button>
          ))}
        </div>}
      </div>
      {loadError && (
        <div className="alert alert-danger d-flex align-items-center flex-wrap gap-2" role="alert">
          No se pudieron cargar las fuentes principales.
          <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => { setLoadError(false); setReload(value => value + 1); }}>
            Reintentar
          </button>
        </div>
      )}
      {!data && !loadError && <p role="status">Cargando reportes…</p>}
      {exportError && <p className="alert alert-danger" role="alert">No se pudo generar la descarga. Intenta nuevamente.</p>}
      {data && (
        <>
          <nav className="nav nav-tabs flex-wrap mb-3 gap-1" aria-label="Tipos de reporte">
            {Object.entries(reports).map(([id, definition]) => (
              <button key={id} type="button" aria-current={tab === id ? 'page' : undefined}
                className={'nav-link' + (tab === id ? ' active' : '')}
                onClick={() => { setTab(id); setExportError(false); }}>{definition.name}</button>
            ))}
          </nav>
          <ReportFilters reportId={tab} range={range} onRange={setRange} today={today} error={error}
            filters={filters || {}} options={filterOptions(data, tab)}
            onFilters={value => setFiltersByTab(previous => ({ ...previous, [tab]: value }))} />
          {report && <ReportView key={tab} report={report} />}
        </>
      )}
    </div>
  );
}
