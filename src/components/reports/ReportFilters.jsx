import { useId } from 'react';
import { filterLabels, reportFilters } from '../../domain/reports/data.js';
import { presets, presetRange } from '../../domain/reports/period.js';

export default function ReportFilters({ reportId, range, onRange, filters, onFilters, options, today, error }) {
  const prefix = useId();
  const id = key => prefix + '-' + key;
  const changeDate = event => onRange({ ...range, preset: 'custom', [event.target.name]: event.target.value });
  const changeFilter = event => onFilters({ ...filters, [event.target.name]: event.target.value });
  const keys = reportFilters(reportId);
  return (
    <section className="card shadow-sm mb-4" aria-labelledby={id('heading')}>
      <div className="card-body">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <h2 className="h5 mb-0" id={id('heading')}>Filtros del reporte</h2>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => onFilters({})}>
            Limpiar filtros de esta vista
          </button>
        </div>
        <div className="row g-3 align-items-end">
          <div className="col-sm-6 col-xl-4">
            <label className="form-label" htmlFor={id('preset')}>Periodo</label>
            <select id={id('preset')} className="form-select" value={range.preset}
              onChange={event => onRange(event.target.value === 'custom'
                ? { ...(range.preset === 'all' ? presetRange('month', today) : range), preset: 'custom' }
                : presetRange(event.target.value, today))}>
              {Object.entries(presets).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {range.preset !== 'all' && ['start', 'end'].map((key, index) => (
            <div className="col-sm-6 col-xl-4" key={key}>
              <label className="form-label" htmlFor={id(key)}>{index ? 'Fecha final' : 'Fecha inicial'}</label>
              <input type="date" id={id(key)} className={'form-control' + (error ? ' is-invalid' : '')}
                aria-invalid={Boolean(error)} aria-describedby={error ? id('error') : id('zone')}
                name={key} value={range[key]} onChange={changeDate} required />
            </div>
          ))}
          {keys.filter(key => key !== 'code').map(key => (
            <div className="col-sm-6 col-xl-4" key={key}>
              <label className="form-label" htmlFor={id(key)}>{filterLabels[key]}</label>
              <select className="form-select" id={id(key)} name={key} value={filters[key] || ''} onChange={changeFilter}>
                <option value="">Todos</option>
                {options[key].map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
          ))}
          {['code', ...(reportId === 'incidencias' ? ['search'] : [])].map(key => (
            <div className={'col-sm-6 ' + (key === 'code' ? 'col-xl-4' : 'col-xl-8')} key={key}>
              <label className="form-label" htmlFor={id(key)}>{key === 'code' ? filterLabels.code : 'Buscar incidencias'}</label>
              <input type="search" id={id(key)} name={key} className="form-control" value={filters[key] || ''}
                onChange={changeFilter} maxLength={100} placeholder={key === 'code' ? 'Código completo o parcial' : 'ID, equipo, laboratorio o descripción'} />
            </div>
          ))}
        </div>
        <p className="small text-body-secondary mb-0 mt-3" id={id('zone')}>
          Fechas en America/Lima. La fecha final incluye todo el día.
        </p>
        {error && <p className="text-danger small mb-0 mt-2" role="alert" id={id('error')}>{error}</p>}
      </div>
    </section>
  );
}
