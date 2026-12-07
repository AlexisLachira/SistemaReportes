import { useId, useMemo, useState } from 'react';
import { formatCell } from '../../domain/reports/presentation.js';

const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const pageSize = 10;

export default function ReportTable({ table, paginated = true }) {
  const [sort, setSort] = useState(null);
  const [page, setPage] = useState(1);
  const heading = useId();
  const rows = useMemo(() => {
    if (!sort) return table.rows;
    const { column, descending } = sort;
    return [...table.rows].sort((a, b) => {
      const first = a[column];
      const second = b[column];
      if (first == null || second == null) return Number(first == null) - Number(second == null);
      const order = typeof first === 'number' && typeof second === 'number' ? first - second : collator.compare(first, second);
      return descending ? -order : order;
    });
  }, [sort, table.rows]);
  const total = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, total);
  const start = (current - 1) * pageSize;
  const visible = paginated ? rows.slice(start, start + pageSize) : rows;
  function changeSort(column) {
    setSort({ column, descending: sort?.column === column && !sort.descending });
    setPage(1);
  }
  return (
    <section className="card shadow-sm mb-3" aria-labelledby={heading}>
      <div className="card-body pb-0">
        <h3 className="h6 mb-2" id={heading}>{table.title}</h3>
        {rows.length > 0 && paginated && (
          <p className="small text-body-secondary">
            {start + 1}–{Math.min(start + pageSize, rows.length)} de {rows.length} registros. La descarga incluye todas las filas filtradas.
          </p>
        )}
      </div>
      {rows.length ? (
        <div className="table-responsive" tabIndex={0} role="region" aria-labelledby={heading}>
          <table className="table table-sm table-hover align-middle mb-0">
            <thead className="table-light">
              <tr>{table.columns.map((column, index) => (
                <th scope="col" key={index} aria-sort={sort?.column === index ? (sort.descending ? 'descending' : 'ascending') : undefined}>
                  <button type="button" className="btn btn-sm btn-link text-dark text-decoration-none fw-semibold text-start px-1"
                    onClick={() => changeSort(index)}>
                    {column}{sort?.column === index && <span aria-hidden="true">{sort.descending ? ' ↓' : ' ↑'}</span>}
                  </button>
                </th>
              ))}</tr>
            </thead>
            <tbody>{visible.map((row, index) => (
              <tr key={index}>{row.map((cell, col) => (
                <td className="px-2 text-break" style={{ minWidth: typeof cell === 'string' && cell.length > 54 ? '13rem' : undefined }} key={col}>
                  {formatCell(cell)}
                </td>
              ))}</tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className="small text-body-secondary px-3 pb-3 mb-0">Sin registros para los filtros aplicados.</p>}
      {paginated && total > 1 && (
        <div className="card-body d-flex justify-content-end align-items-center flex-wrap gap-2">
          <button type="button" className="btn btn-sm btn-outline-secondary" disabled={current <= 1} onClick={() => setPage(current - 1)}>Anterior</button>
          <span className="small">Página {current} de {total}</span>
          <button type="button" className="btn btn-sm btn-outline-secondary" disabled={current >= total} onClick={() => setPage(current + 1)}>Siguiente</button>
        </div>
      )}
    </section>
  );
}
