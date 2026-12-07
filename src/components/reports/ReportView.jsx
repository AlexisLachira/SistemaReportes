import ReportCharts from './ReportCharts.jsx';
import ReportTable from './ReportTable.jsx';
import { actionColumns, actionNote, actionRows, appliedLabel, emptyDiagnosis, formatKpi, institution } from '../../domain/reports/presentation.js';

function ManagementDiagnosis({ report }) {
  return (
    <>
      <section className="card shadow-sm mb-3">
        <div className="card-body">
          <h2 className="h5">Diagnóstico gerencial</h2>
          {report.findings.length ? (
            <ul className="mb-0">
              {report.findings.map(row => <li key={row.issue}><strong>{row.issue}.</strong> {row.evidence}</li>)}
            </ul>
          ) : <p className="mb-0">{emptyDiagnosis}</p>}
        </div>
      </section>
      <ReportTable table={{ title: 'Plan de acción recomendado', columns: actionColumns, rows: actionRows(report) }} paginated={false} />
      <p className="small text-body-secondary mb-4">{actionNote}</p>
    </>
  );
}

export default function ReportView({ report }) {
  const [first, ...others] = report.tables;
  const managed = Boolean(report.findings);
  return (
    <article aria-label={report.title}>
      <header className="card bg-primary-subtle border-primary-subtle mb-3">
        <div className="card-body">
          {managed && <p className="small mb-2">{institution.join(' · ')}</p>}
          <h2 className="h4 mb-2">{report.title}</h2>
          <p className="mb-1"><strong>Periodo</strong> {report.period}</p>
          {managed && <p className="small mb-1">Generado en Lima el {report.generatedAt} · Responsable {report.responsible}</p>}
          <p className="small mb-0"><strong>Filtros aplicados</strong> {appliedLabel(report)}</p>
        </div>
      </header>
      {report.summary && (
        <section className="card shadow-sm mb-3">
          <div className="card-body">
            <h2 className="h5">Resumen ejecutivo</h2>
            {report.summary.map((line, index) => <p className="mb-2" key={index}>{line}</p>)}
          </div>
        </section>
      )}
      <div className="row g-3 mb-4" aria-label="Indicadores">
        {report.kpis.map(metric => (
          <div className="col-sm-6 col-xl-4 col-xxl-3" key={metric.label}>
            <div className="card shadow-sm h-100">
              <div className="card-body">
                <h3 className="h6">{metric.label}</h3>
                <div className="fs-3 fw-semibold text-primary">{formatKpi(metric)}</div>
                <p className="mb-0 small text-body-secondary">{metric.rule}{metric.sample != null && ' (n = ' + metric.sample + ')'}</p>
              </div>
            </div>
          </div>
        ))}
      </div>
      {managed && <><p className="small text-body-secondary mb-2"><strong>Periodo anterior comparable</strong> {report.priorPeriod}</p><ReportTable table={first} paginated={false} /></>}
      <ReportCharts charts={report.charts} />
      {managed && <ManagementDiagnosis report={report} />}
      {(managed ? others : report.tables).map(table => <ReportTable table={table} key={table.title} />)}
      <section className="card mb-3">
        <div className="card-body">
          <h2 className="h6">Criterios y limitaciones</h2>
          <ul className="small text-body-secondary mb-0">{report.notes.map(note => <li key={note}>{note}</li>)}</ul>
        </div>
      </section>
    </article>
  );
}
