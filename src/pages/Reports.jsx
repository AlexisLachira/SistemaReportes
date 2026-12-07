import { useContext, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
  const [searchParams, setSearchParams] = useSearchParams();
  const demo = searchParams.get('demo') === '1';
  const mode = demo ? 'demo' : 'system';
  const [tab, setTab] = useState('incidencias');
  const [ranges, setRanges] = useState({});
  const [filtersByTab, setFiltersByTab] = useState({});
  const [reload, setReload] = useState(0);
  const [snapshot, setSnapshot] = useState(null);
  const [exporting, setExporting] = useState('');
  const [exportError, setExportError] = useState(false);
  const fetchKey = mode + '/' + reload;
  const source = snapshot?.key === fetchKey ? snapshot.data : null;
  const loadError = snapshot?.key === fetchKey && !source;
  const today = source?.referenceDate || limaDate();
  const selection = ranges[mode];
  const range = useMemo(() => selection || presetRange('all', today), [selection, today]);
  const filterKey = mode + '/' + tab;
  const filters = filtersByTab[filterKey];
  const error = rangeError(range);
  const responsible = user?.codigo || 'Administrador';

  useEffect(() => {
    let current = true;
    const request = demo ? import('../data/reportes-demo.json').then(module => module.default) : fetchReports();
    request.then(
      value => { if (current) setSnapshot({ key: fetchKey, data: value }); },
      () => { if (current) setSnapshot({ key: fetchKey, data: null }); },
    );
    return () => { current = false; };
  }, [demo, fetchKey]);

  const data = useMemo(() => source ? prepareData(source, today) : null, [source, today]);
  const report = useMemo(() => data ? buildReport(data, tab, range, filters, { responsible, demo }) : null,
    [data, tab, range, filters, responsible, demo]);

  function toggleDemo() {
    const next = new URLSearchParams(searchParams);
    if (demo) next.delete('demo');
    else next.set('demo', '1');
    setExportError(false);
    setSearchParams(next);
  }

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
        <div className="d-flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={toggleDemo} disabled={Boolean(exporting)}>
            {demo ? 'Ver datos del sistema' : 'Ver datos de demostración'}
          </button>
          {data && ['PDF', 'Excel'].map(format => (
            <button type="button" key={format} className={'btn btn-sm ' + (format === 'PDF' ? 'btn-primary' : 'btn-outline-success')}
              onClick={() => download(format)} disabled={!report || Boolean(exporting)}>
              {exporting === format ? 'Generando ' + format + '…' : 'Descargar ' + format}
            </button>
          ))}
        </div>
      </div>
      {demo && <p className="alert alert-info py-2" role="status">
        Datos ficticios de demostración. {source && 'Fecha de referencia ' + source.referenceDate + '.'}
      </p>}
      {loadError && (
        <div className="alert alert-danger d-flex align-items-center flex-wrap gap-2" role="alert">
          No se pudieron cargar las fuentes principales.
          <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => setReload(value => value + 1)}>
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
          <ReportFilters reportId={tab} range={range} onRange={value => setRanges(previous => ({ ...previous, [mode]: value }))} today={today} error={error}
            filters={filters || {}} options={filterOptions(data, tab)}
            onFilters={value => setFiltersByTab(previous => ({ ...previous, [filterKey]: value }))} />
          {report && <ReportView key={tab} report={report} />}
        </>
      )}
    </div>
  );
}
