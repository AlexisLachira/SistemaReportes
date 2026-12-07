import { randomUUID } from 'node:crypto';
import { Service } from 'json-server/lib/service.js';
import { seriesKey, validateMeasurement } from './predictive-measurement.mjs';

const collection = 'medicionesPredictivas';
const sameId = (a, b) => a != null && b != null && String(a) === String(b);

function send(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(JSON.stringify(data));
}

async function readMeasurement(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes <= 65536) chunks.push(chunk);
  }
  if (bytes > 65536) throw new Error('La medición supera el tamaño permitido.');
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const fields = validateMeasurement(data);
  if (!fields.referenciaTecnica) throw new Error('Indique la referencia técnica que justifica el umbral.');
  return { data, fields };
}

export function protectPredictiveRecords(app, db) {
  const fallback = app.attach;
  const service = new Service(db);

  app.attach = async (req, res) => {
    let url;
    let segments;
    try {
      url = new URL(req.url, 'http://localhost');
      segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
      return send(res, 400, { error: 'Ruta inválida.' });
    }
    const [name, id, extra] = segments;
    const isMeasurement = name?.toLowerCase() === collection.toLowerCase();

    try {
      if (isMeasurement && ['PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        return send(res, 405, { error: 'Las mediciones registradas se conservan en el historial.' });
      }
      if (isMeasurement && !id && req.method === 'POST') {
        let measurement;
        try { measurement = await readMeasurement(req); }
        catch (error) { return send(res, 400, { error: error.message }); }

        const { data, fields } = measurement;
        const equipment = db.data.equipos?.find(e => sameId(e.id, data.equipoId));
        if (!equipment) return send(res, 404, { error: 'Equipo no encontrado.' });

        // JSON Server has no authenticated sessions. Check the supplied ID
        // against the current account and assignment, ignoring client role/name.
        const user = [...(db.data.usuarios || []), ...(db.data.tecnicos || [])]
          .find(account => sameId(account.id, data.usuarioId));
        const assigned = db.data.mantenimientos?.some(work =>
          sameId(work.equipoId, equipment.id) && sameId(work.tecnicoId, user?.id));
        const allowed = user?.rol === 'administrador' ||
          (user?.rol === 'tecnico' && user.estado !== 'Inactivo' && assigned);
        if (equipment.estado === 'Retirado' || !allowed) {
          return send(res, 403, { error: 'No tiene autorización para registrar mediciones de este equipo.' });
        }

        const rows = db.data[collection];
        const key = seriesKey(fields);
        if (rows.some(row => sameId(row.equipoId, equipment.id) && row.fecha === fields.fecha && seriesKey(row) === key)) {
          return send(res, 409, { error: 'Ya existe una medición de esa serie para la fecha indicada.' });
        }
        const saved = {
          ...fields,
          id: randomUUID(),
          equipoId: equipment.id,
          usuarioId: user.id,
          registradoPor: user.nombre || [user.nombres, user.apellidos].filter(Boolean).join(' ') || user.codigo,
          creadoEn: new Date().toISOString()
        };
        // Reserve the date before yielding so concurrent requests see it.
        rows.push(saved);
        try { await db.write(); }
        catch (error) {
          rows.splice(rows.indexOf(saved), 1);
          throw error;
        }
        return send(res, 201, saved);
      }

      if (name?.toLowerCase() === 'equipos' && id && !extra && req.method === 'DELETE') {
        if (db.data[collection].some(row => sameId(row.equipoId, id))) {
          return send(res, 409, { error: 'El equipo tiene mediciones predictivas. Use el estado Retirado.' });
        }
        const item = await service.destroyById('equipos', id, url.searchParams.getAll('_dependent'));
        return item ? send(res, 200, item) : send(res, 404, { error: 'Equipo no encontrado.' });
      }
    } catch (error) {
      console.error('No se pudo actualizar el historial de mediciones:', error);
      return send(res, 500, { error: 'No se pudo guardar el cambio en la base de datos.' });
    }
    return fallback(req, res);
  };
}
