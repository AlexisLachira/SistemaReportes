import { useId } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCell, palette } from '../../domain/reports/presentation.js';

function ReportChart({ graph }) {
  const title = useId();
  const entries = Object.entries(graph.series);
  const isLine = graph.kind === 'line';
  const Chart = isLine ? LineChart : BarChart;
  const hasValues = graph.data.some(row => entries.some(([key]) => Number.isFinite(row[key])));
  const tick = value => value.includes(' al ') ? value.split(' al ')[0] : value.length > 19 ? value.slice(0, 17) + '…' : value;
  return (
    <section className="card h-100 shadow-sm" aria-labelledby={title}>
      <div className="card-body">
        <h3 className="h6 mb-3" id={title}>{graph.title}</h3>
        {hasValues ? (
          <>
            <ResponsiveContainer width="100%" minWidth={0} height={250}>
              <Chart data={graph.data} accessibilityLayer margin={{ left: 4, right: 12, top: 8, bottom: 4 }}>
                <CartesianGrid stroke="#dce5ef" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" minTickGap={22} tickFormatter={tick} tick={{ fontSize: 11 }} />
                <YAxis width={52} domain={graph.max ? [0, graph.max] : [0, 'auto']} tick={{ fontSize: 11 }}
                  tickFormatter={value => formatCell(value) + (graph.unit || '')} />
                <Tooltip formatter={value => formatCell(value) + (graph.unit || '')} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {entries.map(([key, label], index) => isLine ? (
                  <Line key={key} name={label} dataKey={key} stroke={palette[index % palette.length]}
                    strokeWidth={2.4} dot={graph.data.length <= 12} isAnimationActive={false} />
                ) : (
                  <Bar key={key} name={label} dataKey={key} fill={palette[index % palette.length]}
                    radius={[3, 3, 0, 0]} isAnimationActive={false} />
                ))}
              </Chart>
            </ResponsiveContainer>
            <details className="small mt-2">
              <summary>Datos del gráfico</summary>
              <div className="table-responsive mt-2">
                <table className="table table-sm mb-0">
                  <thead><tr><th scope="col">Categoría</th>{entries.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
                  <tbody>{graph.data.map((row, index) => (
                    <tr key={index}><th scope="row">{row.name}</th>{entries.map(([key]) => <td key={key}>{formatCell(row[key])}</td>)}</tr>
                  ))}</tbody>
                </table>
              </div>
            </details>
          </>
        ) : <p className="small text-body-secondary mb-0">Sin valores disponibles para graficar.</p>}
        {graph.note && <p className="small text-body-secondary mt-2 mb-0">{graph.note}</p>}
      </div>
    </section>
  );
}

export default function ReportCharts({ charts }) {
  return (
    <div className="row g-3 mb-4">
      {charts.map(graph => <div className="col-12 col-xxl-6" key={graph.title}><ReportChart graph={graph} /></div>)}
    </div>
  );
}
