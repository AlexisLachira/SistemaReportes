# Evaluación predictiva y cumplimiento preventivo

## Uso
En Inventario → Historial, el administrador o técnico con acceso al equipo registra el indicador, componente, fecha, protocolo comparable, valor y umbral técnico. El administrador puede llevar una alerta al formulario existente de mantenimiento predictivo; no se crea automáticamente una orden ni se cambia el estado operativo. No se generan datos ficticios. Los alumnos no ven el módulo técnico.

## Modelo
Se agrupa por equipo, indicador, componente, protocolo y umbral. Se requiere al menos tres fechas distintas dentro de los últimos 90 días; la última medición debe tener como máximo 30 días. La pendiente b se estima por mínimos cuadrados: b = sum((x-x̄)(y-ȳ))/sum((x-x̄)^2), en unidades/día. Si b>0 y R²≥0.5, se proyecta desde el último valor: días desde la última medición = (umbral-valor)/b; se resta la antigüedad y se redondea hacia arriba. Solo se extrapola hasta 90 días. Una estimación de 30 días o menos genera recomendación; un valor observado sobre el umbral genera alerta inmediata. Los plazos y R² son parámetros académicos de ejemplo, no normas ni garantías de fiabilidad. El umbral se define según especificación y criterio técnico. Cambiar condiciones, componente o umbral crea otra serie. Una medición antigua requiere reevaluación. No se estima una probabilidad ni fecha cierta de falla.

## Compatibilidad y despliegue
La nueva colección `medicionesPredictivas: []` se añade a las bases de desarrollo y backend sin modificar los registros anteriores. Si el backend está desplegado por separado, agregar la colección a su base persistente y reiniciar según corresponda antes de habilitar el módulo. Hacer respaldo; no reemplazar una base de producción con los archivos de ejemplo. Si el endpoint no está disponible, el inventario muestra No disponible y el historial indica el error. JSON Server y los permisos del frontend son los del prototipo existente; no constituyen autenticación/autorización robusta en servidor. Los registros concurrentes requieren validación transaccional en un backend real.

El calendario preventivo conserva su frecuencia y cálculo por último preventivo, pero separa fecha límite, cumplimiento y cita programada. El correctivo no cambia.

## Verificación
Ejecutar `npm ci`, `npm test`, `npm run build` y `npm run lint`. Probar con una copia de datos: registrar tres mediciones comparables, verificar proyección, crear una cita predictiva, comprobar que una cita preventiva posterior al vencimiento conserva la alerta y repetir el flujo correctivo. No fusionar sin verificar el entorno desplegado.
