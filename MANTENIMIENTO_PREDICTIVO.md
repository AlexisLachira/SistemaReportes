# Mantenimiento Preventivo y Evaluación Predictiva — Sistema de Reporte de Equipos (UNP)

Este documento describe los criterios matemáticos, la arquitectura, la integración funcional, la migración de base de datos, las pruebas y la reversión del módulo de planificación preventiva y evaluación predictiva implementado en la rama `feature/mantenimiento-predictivo`.

---

## 1. Diferencias entre mantenimiento correctivo, preventivo y predictivo

| Característica | Mantenimiento Correctivo | Mantenimiento Preventivo | Mantenimiento Predictivo |
| :--- | :--- | :--- | :--- |
| **Origen** | Falla real o incidente reportado sobre un equipo (`incidencias`). | Cumplimiento de un intervalo periódico programado por calendario. | Análisis cuantitativo de tendencia en mediciones históricas de condición. |
| **Condición del equipo al iniciar** | Generalmente `Dañado` (hasta iniciar la reparación y pasar a `En mantenimiento`). | `Disponible` y sin incidencias abiertas. | `Disponible` y sin incidencias abiertas. |
| **Flujo de trabajo** | Reporte ➔ Revisión ➔ Asignación ➔ Inicio ➔ Avances ➔ Reparada ➔ Cerrada. | Programación directa ➔ Inicio ➔ Resultado ➔ Finalizado. | Mediciones ➔ Evaluación matemática ➔ Alerta ➔ Programación autorizada ➔ Ejecución. |
| **Efecto en el calendario preventivo** | **No** reinicia la fecha límite preventiva. | Al finalizar (`fechaFin`), reinicia el cálculo de la próxima fecha límite. | **No** reinicia la fecha límite preventiva ni oculta una falla abierta. |
| **Automatización** | Manual mediante flujo de incidencias. | Cálculo determinista de fecha límite, días restantes y estado de cumplimiento. | Regresión lineal simple; requiere autorización explícita del administrador para programar la orden. |

---

## 2. Fundamento matemático de los cálculos

### 2.1. Planificación y cumplimiento preventivo

Todos los cálculos de fechas utilizan la zona horaria de Perú (`America/Lima`, UTC-5).

1. **Fecha base ($F_{\text{base}}$):**
   - Si existe al menos un mantenimiento preventivo finalizado (`fechaFin`), se toma la `fechaFin` más reciente (normalizada a `America/Lima`).
   - En caso contrario, se utiliza la fecha de adquisición del equipo (`fechaAdquisicion`).
2. **Frecuencia ($f$):**
   - Se toma la frecuencia en meses configurada en el último mantenimiento preventivo (`frecuenciaMeses`), o la configurada en el equipo (`frecuenciaPreventivoMeses`).
   - Valor predeterminado: **$f = 6$ meses** (rango válido: 1 a 60 meses).
3. **Fecha límite ($F_{\text{límite}}$):**
   $$F_{\text{límite}} = F_{\text{base}} + f\text{ meses}$$
   Con ajuste automático al último día válido del mes destino (por ejemplo, `2026-01-31 + 1 mes = 2026-02-28`).
4. **Días restantes ($D_r$):**
   $$D_r = F_{\text{límite}} - F_{\text{actual}}$$
5. **Clasificación de cumplimiento preventivo (`complianceLabel`):**
   - **No aplica (retirado):** cuando `estado === 'Retirado'`.
   - **Sin programación:** cuando no existe ni `fechaFin` preventiva ni `fechaAdquisicion` válida.
   - **Preventivo vencido:** cuando $D_r < 0$.
   - **Preventivo próximo:** cuando $0 \le D_r \le 30$.
   - **Preventivo al día:** cuando $D_r > 30$.

La **fecha límite** ($F_{\text{límite}}$), el **cumplimiento preventivo**, la **fecha programada de cita** (`fechaProgramada`), el **estado de ejecución** (`Programado`, `En proceso`, `Finalizado`) y el **estado operativo del equipo** (`Disponible`, `En mantenimiento`, `Dañado`, `Retirado`) se mantienen separados. Una cita programada posterior a $F_{\text{límite}}$ **no oculta** que el cumplimiento preventivo esté vencido.

---

### 2.2. Evaluación predictiva mediante regresión lineal simple

El módulo evalúa series homogéneas de mediciones agrupadas por:
$$\text{Serie} = (\text{equipoId},\ \text{indicador},\ \text{componente},\ \text{protocolo},\ \text{umbral})$$

Nunca se mezclan mediciones de distintos equipos, componentes, indicadores, condiciones de medición ni umbrales.

#### Modelo de regresión por mínimos cuadrados
Sobre las $n$ mediciones de fechas distintas dentro de la ventana de análisis (90 días hacia atrás desde `today` en `America/Lima`):

$$y = a + bx$$

Donde:
- $x_i$: días transcurridos desde la primera medición de la ventana hasta la medición $i$.
- $y_i$: valor obtenido del indicador en la medición $i$.
- $\bar{x} = \frac{1}{n}\sum_{i=1}^{n} x_i$, $\quad \bar{y} = \frac{1}{n}\sum_{i=1}^{n} y_i$.
- **Pendiente ($b$, tasa de deterioro diaria):**
  $$b = \frac{\sum_{i=1}^{n}(x_i - \bar{x})(y_i - \bar{y})}{\sum_{i=1}^{n}(x_i - \bar{x})^2}$$
- **Intercepto ($a$):**
  $$a = \bar{y} - b\bar{x}$$
- **Coeficiente de determinación ($R^2$):**
  $$R^2 = \frac{\left[\sum_{i=1}^{n}(x_i - \bar{x})(y_i - \bar{y})\right]^2}{\left[\sum_{i=1}^{n}(x_i - \bar{x})^2\right]\left[\sum_{i=1}^{n}(y_i - \bar{y})^2\right]}$$
  *Si la varianza de las mediciones es cero, la pendiente es cero y la fórmula de $R^2$ queda indefinida. La interfaz indica que el ajuste no es estimable y la serie no genera alerta.*

#### Estimación de tiempo hasta el umbral
Para indicadores donde un aumento representa deterioro ($b > 0$) y con ajuste suficiente ($R^2 \ge 0.5$):

$$T_{\text{última}} = \frac{U - y_{\text{último}}}{b}$$

Donde $U$ es el umbral técnico configurado y $y_{\text{último}}$ es el último valor observado. Descontando la antigüedad de la última medición ($\text{edad} = F_{\text{actual}} - F_{\text{última}}$):

$$T_{\text{restante}} = \max\left(0,\ \lceil T_{\text{última}} - \text{edad} \rceil\right)$$

Solo se proyecta si $T_{\text{última}} \le 90$ días (horizonte máximo de proyección).

#### Clasificación de estados predictivos
1. **No aplica (retirado):** equipo en estado `Retirado`.
2. **Sin evaluación:** sin mediciones válidas registradas para la serie.
3. **Medición desactualizada:** $\text{edad} > 30$ días.
4. **Umbral alcanzado:** $y_{\text{último}} \ge U$ (días estimados $= 0$).
5. **Datos insuficientes:** menos de 3 mediciones de fechas distintas en la ventana de 90 días.
6. **Tendencia no concluyente:** serie con varianza temporal nula o ajuste inferior a $0.5$ en una serie no constante.
7. **Intervención recomendada:** $b > 0$, $R^2 \ge 0.5$, $T_{\text{última}} \le 90$ y $T_{\text{restante}} \le 30$ días.
8. **Sin alerta inmediata:** tendencia constante ($b = 0$), decreciente con ajuste suficiente, o proyección positiva fuera de los próximos 30 días (o más allá del horizonte de 90 días).

---

## 3. Variables utilizadas

| Variable | Descripción | Unidad / Tipo |
| :--- | :--- | :--- |
| `equipoId` | Identificador interno del equipo evaluado. | String / ID |
| `indicador` | `Temperatura bajo carga`, `Desgaste SSD`, `Sectores pendientes HDD`. | String |
| `componente` | Componente específico evaluado (ej. `CPU`, `SSD 1`, `HDD 1`). | String |
| `fecha` | Fecha de la medición (`YYYY-MM-DD`, no futura en `America/Lima`). | Fecha ISO |
| `valor` | Magnitud medida bajo el protocolo definido. | Número (entero en HDD) |
| `unidad` | `°C`, `%` o `sectores`. | String |
| `umbral` | Límite técnico de intervención definido según fabricante/criterio. | Número |
| `protocolo` | Condiciones reproducibles de medición (carga, herramienta, ambiente). | String |
| `referenciaTecnica` | Justificación técnica del umbral (datasheet, norma o especificación). | String |
| `registradoPor` / `usuarioId` | Usuario administrador o técnico responsable del registro. | String |

---

## 4. Ejemplos matemáticos ilustrativos

Los valores y umbrales de estos ejemplos son ficticios. Cada umbral de uso debe apoyarse en la referencia técnica del componente evaluado.

### Ejemplo A. Temperatura de procesador bajo carga
- Serie para `CPU`, protocolo `"Estrés 10 min"`, umbral $U = 85\ ^\circ\text{C}$, fecha actual `2026-12-06`:
  - `2026-11-15` ($x_1 = 0$): $y_1 = 60\ ^\circ\text{C}$
  - `2026-11-22` ($x_2 = 7$): $y_2 = 65\ ^\circ\text{C}$
  - `2026-12-06` ($x_3 = 21$): $y_3 = 75\ ^\circ\text{C}$
- Promedios: $\bar{x} = \frac{0+7+21}{3} = 9.333$, $\bar{y} = \frac{60+65+75}{3} = 66.667$.
- Pendiente: $b = \frac{163.333}{228.667} = \frac{5}{7} \approx 0.714\ ^\circ\text{C/día}$.
- Intercepto: $a = 66.667 - 0.714(9.333) = 60.00\ ^\circ\text{C}$.
- Ajuste: $R^2 = 1.00 \ge 0.5$.
- Tiempo desde la última medición ($\text{edad} = 0$):
  $$T = \frac{85 - 75}{5/7} = 14\text{ días}$$
- Resultado: **$T_{\text{restante}} = 14$ días $\le 30$ ➔ `Intervención recomendada`**.

### Ejemplo B: Descuento de antigüedad
Si la última medición ($60\ ^\circ\text{C}$) se tomó el `2026-11-26` (hace $\text{edad} = 10$ días desde `2026-12-06`), con pendiente $b = 1.0\ ^\circ\text{C/día}$ hacia $U = 85\ ^\circ\text{C}$:
- $T_{\text{última}} = (85 - 60) / 1.0 = 25$ días.
- $T_{\text{restante}} = 25 - 10 = 15$ días ➔ `Intervención recomendada`.

### Ejemplo C: Preventivo vencido con cita posterior
- Último preventivo finalizado: `2026-06-01`, frecuencia $6$ meses ➔ $F_{\text{límite}} = \text{2026-12-01}$.
- Fecha actual: `2026-12-06` ➔ $D_r = -5$ días ➔ `complianceLabel = "Preventivo vencido"`.
- Cita programada: `2026-12-15` ➔ `scheduled = "2026-12-15"`, `label = "Preventivo programado"`.
- El inventario muestra **ambos**: el cumplimiento vencido (`-5` días) y la cita futura programada.

---

## 5. Justificación de los parámetros iniciales

Los criterios iniciales configurados en `src/domain/predictive.js` (`policy`) son **decisiones académicas iniciales de diseño** y **no representan estándares universales ni garantías de fiabilidad**:

| Parámetro | Valor inicial | Justificación técnica y académica |
| :--- | :--- | :--- |
| `minSamples` | `3` fechas distintas | Una recta con 2 puntos tiene $R^2 = 1$ trivialmente sin grado de libertad para evaluar ruido; 3 fechas distintas permiten verificar linealidad mínima. |
| `windowDays` | `90` días | Acota la regresión al comportamiento reciente del componente para evitar que mediciones de hace varios meses distorsionen una degradación actual. |
| `maxAgeDays` | `30` días | Exige datos vigentes antes de emitir alertas operativas; una medición antigua requiere nueva inspección. |
| `minR2` | `0.5` | Filtra series con alta dispersión aleatoria donde una tendencia lineal no explica razonablemente el comportamiento. |
| `horizonDays` | `90` días | Evita extrapolaciones injustificadas a largo plazo a partir de ventanas cortas. |
| `alertDays` | `30` días | Ventana operativa para que el administrador revise la evidencia y programe una atención preventiva/predictiva antes de alcanzar el umbral. |

---

## 6. Limitaciones del modelo

1. **Linealidad aproximada:** Muchos fenómenos físicos (degradación súbita de discos o fallas eléctricas) no son lineales; el modelo solo aproxima tendencias lineales locales.
2. **No predice fallas exactas ni probabilidades:** Únicamente estima cuándo un indicador podría alcanzar un umbral de condición definido técnicamente.
3. **Sensibilidad a condiciones de medición:** Cambiar la carga, herramienta o temperatura ambiente invalida la comparación; por ello la serie se separa por `protocolo`.
4. **Prototipo JSON Server:** Al registrar una medición se consulta la cuenta y la asignación en la base del servidor. JSON Server recibe el identificador de usuario del cliente y carece de sesiones autenticadas. El identificador declarado no demuestra la identidad real del solicitante. La validación de asignaciones y duplicados se ejecuta en una instancia del prototipo.

---

## 7. Instrucciones de uso

1. **Inventario (`/inventario`):**
   - Muestra separadamente el estado **Operativo**, **Seguimiento preventivo** (estado de cumplimiento, fecha límite y días restantes/vencidos, además de cita si existe) y **Evaluación predictiva**, junto con filtros para ambos.
   - Al registrar o editar equipos (`/nuevo-equipo`, `/editar-equipo/:id`), se puede configurar la frecuencia preventiva en meses (predeterminada: 6).
2. **Historial del equipo (`/equipo/:codigo/historial`):**
   - Administradores y técnicos autorizados visualizan el bloque **Evaluación predictiva**, pueden registrar mediciones con los 10 campos requeridos (indicador, componente, fecha, valor, unidad, umbral, protocolo, referencia técnica, responsable e identificador del equipo) y revisar la ecuación ($a, b, R^2$), mediciones utilizadas y días estimados.
   - Si aparece `Umbral alcanzado` o `Intervención recomendada` y el equipo está disponible sin incidencias abiertas, el administrador puede pulsar **Programar predictivo** para abrir la programación desde esa serie. Al guardar se vuelve a calcular la alerta del equipo, y la orden conserva el resultado, la política, la fecha de evaluación y las mediciones usadas en `evidenciaPredictiva`. Si se cambia de equipo o tipo, se limpia la selección de evidencia.
3. **Panel del administrador y Panel del técnico (`/`):**
   - El **Administrador** visualiza un resumen de preventivos vencidos, próximos y alertas predictivas con acceso al historial y programación.
   - El **Técnico** visualiza sus trabajos programados (preventivos/predictivos) y acceso rápido a mediciones e historial.
4. **Reportes (`/reportes`):**
   - El reporte de **Equipos** (tabla, PDF y Excel) y el **Informe Ejecutivo PDF** incorporan el estado de cumplimiento preventivo, la fecha límite preventiva y la evaluación predictiva.

---

### Demostración local con datos ficticios

Ejecuta `node tests/preview.mjs --predictivo` desde la raíz del proyecto y abre [el historial del equipo de demostración](http://127.0.0.1:5419/equipo/740899504221/historial). Inicia sesión como administrador si la aplicación te lo pide. La serie muestra lecturas de 60, 70 y 80 °C, tomadas a intervalos de 10 días. Con el umbral ficticio de 85 °C se obtiene una pendiente de 1 °C por día, R² de 1 y una recomendación de intervención en 5 días.

La demostración usa una copia temporal y se cierra al escribir `stop` en su terminal o al cumplirse 15 minutos.

## 8. Cambios realizados en la base de datos

- La colección independiente `medicionesPredictivas` se vincula mediante `equipoId`. La migración de arranque permite trabajar con ambos archivos existentes sin publicar una copia de sus registros.
- En `backend/dev-server.mjs`, al iniciar se verifica si `medicionesPredictivas` existe y, de no existir, se inicializa como arreglo vacío sin alterar, borrar ni renumerar las colecciones existentes (`usuarios`, `tecnicos`, `equipos`, `incidencias`, `mantenimientos`, `historialIncidencias`).
- En `src/services/api.js`, se añadieron `getMediciones` y `createMedicion`, y `deleteEquipo` protege equipos con mediciones registradas recomendando el estado `Retirado`.
- La API valida los registros usando las mismas reglas que el formulario. Rechaza duplicados por fecha y serie, identifica al responsable desde la colección de cuentas y protege el historial frente a la eliminación del equipo. Las mediciones de prueba se guardan únicamente en una copia temporal.

---

## 9. Procedimiento de instalación y migración

```bash
# 1. Instalar dependencias exactas
npm ci

# 2. Verificar pruebas automatizadas (unitarias e integración), compilación y linter
npm test
npm run build
npm run lint

# 3. Iniciar API de desarrollo (migra automáticamente medicionesPredictivas si falta)
npm run server

# 4. En otra terminal, iniciar frontend
npm run dev
```

*Para una base persistente separada*, respalda el JSON y apunta el comando de inicio a ese archivo. El servidor agrega la colección al arrancar si falta. Para ejecutar desde `backend`, `npm start` usa `db.json`, respeta `PORT` cuando está definido e incluye la carpeta `public` que JSON Server espera.

---

## 10. Procedimiento para revertir los cambios

1. **Respaldo preventivo:** Copiar el archivo de datos vigente (`src/data/db.json` o `backend/db.json`) antes de revertir.
2. **Revertir a nivel de código (sin perder datos históricos existentes):**
   ```bash
   # Volver a la rama principal sin fusionar la rama de característica
   git checkout main
   ```
   O bien revertir el commit específico en la rama de trabajo:
   ```bash
   git revert <commit_hash>
   ```
3. **Base de datos:** La colección `medicionesPredictivas` es independiente; si se revierte el código, los demás módulos (`incidencias`, `mantenimientos`, `equipos`, `historialIncidencias`) continúan operando intactos sin requerir eliminación destructiva de registros.
