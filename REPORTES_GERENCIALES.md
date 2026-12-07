# Centro de reportes gerenciales

El administrador accede desde **Reportes**. El módulo reúne seis vistas de consulta con el mismo periodo, gráficos, indicadores y descargas. Se desarrolló sobre `e43665e`, que incorpora la planificación preventiva y la evaluación predictiva. Consume los servicios existentes, incluidos los de historial y mediciones. La ruta conserva su protección por rol. Las consultas, descargas y recomendaciones no escriben en la API.

## Uso y filtros

En Vercel, **Ver datos de demostración** abre los seis reportes con registros ficticios de un archivo separado. La fecha de referencia fija mantiene visibles los ejemplos de comparación y evaluación predictiva. Las descargas incluyen la marca **Demostración**. Puedes volver a la fuente habitual con **Ver datos del sistema**. Cada fuente conserva sus filtros durante la sesión en el módulo.

1. Selecciona el reporte y el periodo. La vista comienza en **Todo el historial**. Al cambiar de reporte, el periodo se conserva y cada vista recupera sus propios filtros.
2. Ajusta laboratorio, tipo de equipo y código patrimonial. El código se compara como texto y admite una búsqueda parcial, incluidos ceros iniciales.
3. Completa los filtros adicionales según la vista. En Incidencias también puedes buscar por ID, código, tipo de equipo, laboratorio, estado, prioridad o descripción. La búsqueda modifica la tabla, los indicadores, los gráficos y las descargas.
4. Puedes ordenar las columnas y paginar las tablas. La descarga contiene todas las filas del modelo filtrado. El orden manual de la tabla afecta su presentación en pantalla.

| Reporte | Filtros adicionales | Resultado |
| --- | --- | --- |
| Incidencias | Estado actual, prioridad, técnico correctivo vinculado y búsqueda | Eventos de registro y resolución, pendientes de la cohorte, distribuciones y equipo recurrente |
| Equipos | Estado actual de inventario | Inventario, actividad histórica por equipo, último trabajo finalizado, condición y evaluación técnica de reemplazo |
| Técnicos | Técnico, estado actual del técnico, tipo de trabajo y prioridad asignada | Programación, inicio, finalización, pendientes, composición de la carga, tiempos y cumplimiento |
| Laboratorios | Los tres filtros de inventario y actividad comunes | Cantidades, tasas con denominador explícito, vencimientos, alertas y recurrencia |
| Mantenimientos | Técnico, estado actual de ejecución, tipo y prioridad asignada | Detalle de fechas, actividades, resultados, cumplimiento, duración y evidencia |
| Gerencial | Técnico, tipo de mantenimiento y prioridad para los eventos que tienen ese atributo | Resumen, indicadores, comparación, visualizaciones, diagnóstico y plan de acción |

En el gerencial, el tipo de mantenimiento filtra trabajos y mantiene la cohorte de incidencias. Técnico y prioridad filtran los eventos con esos atributos. Los indicadores de inventario usan laboratorio, tipo de equipo y código. Los códigos de técnicos y de la cuenta generadora identifican las responsabilidades sin incorporar la ficha personal.

## Periodos y fuentes

Las fechas de calendario se interpretan en **America/Lima**. El día inicial y el final se incluyen completos. Una fecha ISO con hora y zona se convierte primero al día local. El módulo señala fechas inválidas y rangos invertidos y bloquea la generación hasta corregirlos. Hoy, últimos siete días y últimos treinta días incluyen hoy. Mes, trimestre y año actuales comienzan en el primer día de su calendario y terminan hoy. Mes anterior abarca ese mes completo. El rango personalizado permite consultar programación futura.

| Fuente | Campos y uso |
| --- | --- |
| `incidencias` | `fecha` para registro. Prioridad, estado, código, laboratorio y tipo consignados en el incidente. Si falta laboratorio o tipo, se consulta el inventario vinculado. |
| `historialIncidencias` | `fecha` y acciones de reparación, resolución o cierre. Se combina con `fechaFin` de los correctivos vinculados. Se toma la primera fecha documentada por incidencia y se descartan resoluciones anteriores al día de registro. |
| `mantenimientos` | `fechaProgramada`, `fechaInicio` y `fechaFin` para programación, inicio y finalización, respectivamente. Se usa el laboratorio de la incidencia cuando existe ese dato. Los trabajos independientes usan el inventario actual. |
| `equipos` | Código patrimonial, tipo, laboratorio, estado, criticidad, adquisición y parámetros del ciclo preventivo. Los estados son los vigentes al consultar. |
| `tecnicos` | ID, código institucional y estado. Un trabajo vinculado a un técnico cuya ficha ya no aparece queda identificado como **Sin ficha**. |
| `medicionesPredictivas` | Evaluación vigente mediante las reglas del módulo predictivo. El detalle del trabajo presenta la evidencia estructurada guardada o la evidencia manual de condición. |

Las relaciones usan ID de equipo si está presente, relación con la incidencia cuando corresponde y código patrimonial para registros legados. Para medir actividad se cuenta cada evento en su propia fecha. La tabla de mantenimientos incluye trabajos con cualquier evento dentro del rango y, en **Todo el historial**, también permite localizar registros sin fechas utilizables.

## Indicadores y fórmulas

`N/D` indica ausencia de una base calculable o de una fuente disponible. Los promedios de horas requieren dos timestamps válidos con zona y un intervalo no negativo. Las fechas que conservan solo el día sirven para conteos e indicadores diarios. El tiempo declarado por el técnico se muestra en el detalle como un dato separado. Los promedios y porcentajes indican `n` cuando corresponde a su fórmula.

| Indicador | Fórmula y unidad | Referencia temporal |
| --- | --- | --- |
| Disponibilidad | 100 × disponibles / activos con estado reconocido. Activos son Disponible, Dañado y En mantenimiento. Retirados y sin estado se muestran aparte. | Estado actual del inventario |
| Incidencias registradas y resueltas | Dos conteos de incidencias únicas, por registro y por primera resolución documentada. Una resolución puede corresponder a una incidencia registrada antes del intervalo. | `fecha` de incidencia y día de resolución documentado |
| Tasa de resolución | 100 × incidencias de la cohorte con resolución documentada al corte / incidencias registradas en la cohorte hasta el corte. Si hay una incidencia ya resuelta sin fecha verificable o un estado ausente que impide decidir, se muestra N/D. | Corte al fin del periodo o al día de consulta si el periodo sigue abierto |
| Pendientes y críticas pendientes | Incidencias registradas en el periodo que siguen abiertas. El indicador de críticas usa prioridad **Crítica** del registro. El diagnóstico también señala equipos de criticidad actual crítica. | Registro del periodo y estado vigente |
| Tiempo medio de atención | Media de horas desde el registro de la incidencia hasta el primer inicio correctivo válido. | Cohorte por fecha de registro |
| MTTR correctivo | Suma de horas entre inicio y fin de correctivos medibles / cantidad de correctivos medibles. | Correctivos finalizados en el periodo |
| Trabajos programados, iniciados y finalizados | Conteos de trabajos por cada fecha de evento. La distribución muestra Correctivo, Preventivo y Predictivo. | Programación, inicio y finalización, respectivamente |
| Carga pendiente | Trabajos programados en el periodo que siguen programados o en proceso. Se puede consultar por técnico. | Fecha programada y estado visible hoy |
| Cumplimiento de inicio | 100 × inicios en día programado o anterior / trabajos programados en el periodo con inicio válido. Se excluyen inicios posteriores al día de fin. | `fechaProgramada` e inicio en días de Lima |
| Cumplimiento preventivo | 100 × activos al día o próximos / activos con vencimiento calculable. El ciclo usa el último preventivo válido o la adquisición y la frecuencia definida por el módulo de mantenimiento. | Evaluación del ciclo al día de consulta |
| Preventivos vencidos | Activos cuyo vencimiento preventivo calculado precede hoy. | Vencimiento del ciclo evaluado hoy |
| Cobertura predictiva | 100 × activos con evaluación vigente concluyente / activos con estado reconocido. Incluye Sin alerta inmediata, Intervención recomendada y Umbral alcanzado. | Evaluación actual de mediciones válidas |
| Alertas predictivas | Equipos activos con Intervención recomendada o Umbral alcanzado. Un equipo cuenta una vez. El fallo del servicio produce N/D. | Evaluación actual |
| Fallas recurrentes | Equipos identificados con dos o más incidencias registradas en el periodo. El detalle muestra el número de registros. | Fecha de registro |
| Incidencias por 100 activos | 100 × incidencias registradas en el laboratorio / activos con estado reconocido en el laboratorio. Puede superar 100. | Eventos del periodo e inventario actual |
| Último mantenimiento realizado | Última fecha de finalización válida de cualquier tipo en el historial del equipo. | Todo el historial hasta el día de consulta |
| Evaluación de reemplazo | Equipo vigente con dos o más incidencias y, además, estado Dañado o dos correctivos finalizados en el periodo. La fecha de adquisición aporta contexto a la evaluación técnica. | Eventos del periodo y estado actual |

## Comparación y diagnóstico gerencial

Para un periodo cerrado de duración definida, se compara con los mismos días de calendario inmediatamente anteriores a su inicio. La diferencia absoluta es actual menos anterior. En la tasa de resolución se expresa en puntos porcentuales. La variación relativa es 100 × (actual − anterior) / anterior. Si el anterior vale cero, la variación relativa se informa como N/D. La dirección se determina con dos decimales. Todo el historial o un rango que termina en el futuro carecen de un periodo anterior comparable.

Se comparan registros, resoluciones, tasa de resolución, MTTR, finalizaciones por mantenimiento y recurrencia. Los indicadores de estado actual quedan fuera de la comparación histórica. Las tendencias muestran hasta 30 intervalos de días consecutivos. Cuando un intervalo agrupa varios días, el gráfico y su tabla indican su alcance.

El diagnóstico usa reglas visibles en los indicadores y en el detalle. Señala laboratorios por debajo de 80 % de disponibilidad, incidencias pendientes con prioridad o equipo crítico, activos con ciclo vencido, equipos con alerta predictiva vigente, recurrencia y trabajos pendientes del periodo. También identifica un aumento en registros o MTTR, o una disminución en resoluciones o tasa. Son variaciones para revisión y pueden depender del volumen, la complejidad y la muestra. Cada recomendación indica evidencia, prioridad, responsable sugerido y plazo para revisión.

## Descargas y límites

La vista previa y las descargas usan el mismo modelo. El PDF incluye identidad institucional, periodo, filtros, gráficos, pies numerados, indicadores y detalle. El gerencial incorpora además resumen, diagnóstico y recomendaciones. Excel organiza resumen, indicadores, detalle, comparación y recomendaciones en hojas según el reporte, con los valores de los gráficos en su propia hoja. Los códigos se exportan como texto y las cifras como valores numéricos.

Los reportes omiten fichas de cuenta y datos de contacto. Los textos técnicos pasan por un filtro que oculta nombres conocidos, correos, enlaces, identificadores personales y etiquetas de credenciales reconocibles. Los campos de texto libre pueden contener información que no sigue un formato reconocible y requieren revisión antes de compartir una descarga.

El sistema carece de un historial completo de estados de equipo y técnico. Por ello, una consulta de meses anteriores conserva el inventario, estado y condición actuales, con los eventos del periodo seleccionado. Si falla el historial de incidencias, siguen disponibles las resoluciones respaldadas por una finalización correctiva y la pantalla indica que la fuente está incompleta. Si falla el servicio de mediciones, los indicadores predictivos afectados muestran `N/D`. Las resoluciones sin fecha verificable no se agregan al conteo por fecha de resolución.

## Organización y pruebas

- `src/pages/Reports.jsx` controla las fuentes, la selección de vista y el rango compartido.
- `src/components/reports/` contiene filtros, gráficos Recharts, tablas y presentación.
- `src/domain/reports/` contiene fechas, enlace y filtros de datos, indicadores, comparación, diagnóstico y exportaciones.
- `tests/reports.test.mjs` prueba los límites de Lima, rangos, filtros combinados, los seis modelos, muestras, estados, evidencia, privacidad y lectura de las exportaciones.
- `tests/workflow.test.mjs` verifica los flujos vigentes mediante JSON Server temporal y su lectura en reportes. La base temporal de esta prueba inicia sin mediciones heredadas para aislar el caso de borrado con historial.

Para verificar en una copia de trabajo, ejecuta `npm test`, `npm run build` y `npm run lint`.
