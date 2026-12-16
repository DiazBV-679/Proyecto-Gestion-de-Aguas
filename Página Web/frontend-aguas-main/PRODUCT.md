# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Cuatro públicos confirmados, en este orden de prioridad:

1. **Ciudadanía y público general** (principal): personas sin formación técnica que quieren saber cuánta agua se extrae en su cuenca o cerca de ella. Llegan sin contexto previo, desde computador o celular.
2. **Funcionarios de la DGA y fiscalización**: revisan extracciones, comparan lo medido con lo autorizado y validan los datos. Son quienes emiten las observaciones que el producto va cerrando.
3. **Titulares de derechos, juntas de vigilancia y APR**: consultan sus propias obras y las de su cuenca.
4. **Investigadores, consultoras y prensa**: analizan series largas, descargan datos y los citan.

## Product Purpose

Aguas Transparentes es el visualizador público de **extracciones efectivas de agua** en Chile, construido a partir de los datos que los titulares de obras reportan a la Dirección General de Aguas (DGA). Existe para que cualquiera pueda abrir un mapa, ubicar un lugar y entender cuánta agua se extrae allí y cómo ha evolucionado.

La tarea que debe ser más fácil: **ver cuánta agua se extrae en un lugar** (encontrar una cuenca u obra en el mapa y leer su caudal y su evolución en el tiempo).

Éxito: una persona sin formación técnica llega a un número correcto y comprensible de su cuenca sin ayuda, y un funcionario o investigador puede llegar al dato exacto detrás de ese número.

## Positioning

El visualizador sale de los datos oficiales que reporta cada titular a la DGA, a nivel de obra, y los junta con los derechos autorizados (CPA) y con la georreferenciación validada de cada obra. Un tercero no podría afirmar lo mismo: la fuente es la DGA y el proyecto es parte de su convenio de visualización.

## Operating Context

- Los datos llegan de la DGA en entregas (planillas por cuenca) que se validan y cargan en una base Azure SQL. El visualizador consulta un resumen ya preparado, no las 100 millones de mediciones directamente.
- El proyecto responde a un **convenio con la DGA** que lo obliga a, entre otras cosas, permitir descargar toda la data obtenida en Excel o texto plano. Las observaciones de la DGA se registran y se prueban una a una (`docs/REGISTRO-PRUEBAS.md`, `docs/ACTA-REGRESION-OBSERVACIONES.md`).
- Se despliega en dos lugares: Azure Static Web Apps (producción propia del equipo) y la infraestructura de la DGA (GitLab + Kubernetes, bajo la ruta `/aguas-transparentes`). Solo el despliegue de Azure envía analítica de uso.
- La base de datos es serverless y se pausa: la primera carga tras un rato sin uso puede tardar bastante más. El producto debe tolerarlo sin parecer roto.
- Las coordenadas de origen son UTM (husos 18 y 19). El campo HUSO de la DGA no es confiable; el huso resuelto lo calcula el sistema.

## Capabilities and Constraints

- Mapa de obras con filtros (región, cuenca, subcuenca, SHAC, APR, junta, tipo de punto, código de obra), herramientas de dibujo y análisis por cuenca, subcuenca y SHAC.
- Panel de una obra: caudal, nivel freático o altura limnimétrica, derechos (caudal medido vs autorizado y extracción anual vs volumen permitido), y descarga de datos con vista previa, selección de columnas y rango de fechas en CSV, Excel y Parquet.
- Los puntos se identifican por coordenada (UTM norte, UTM este): varias obras pueden compartir una coordenada.
- Hay coordenadas inválidas en el dato de origen (32 coordenadas hoy). El mapa no las dibuja, pero las obras siguen apareciendo en búsquedas y conteos.
- Los datos personales de titulares (RUT, correo, teléfono, dirección) no se exponen: la API publica solo nombre y RUT del titular.
- Idioma: español de Chile. Números con punto de miles y coma decimal; fechas en formato local.
- Un promedio de cuenca pesa igual a cada obra, sin importar con qué frecuencia reporte (decisión sobre la observación 4.9); mínimo y máximo son extremos de las mediciones.
- Fuera de alcance por ahora: modo oscuro, aplicación nativa, identificación de usuarios (la analítica es anónima y sin cookies).

## Brand Commitments

- Nombre: **Aguas Transparentes**, con subtítulo "Visualizador de Extracciones Efectivas".
- Logos institucionales en el encabezado: DGA (sobre placa blanca, porque su azul y rojo no se leen sobre el cian) y Duoc UC. Archivos en `public/logos/`.
- Tono sobrio e institucional; el encabezado no compite con el mapa (sin animaciones).

## Evidence on Hand

- Documentación del sistema y de decisiones: `docs/ARCHITECTURE.md`, `docs/DISENO-DESTINO.md`, `docs/FUNCIONALIDADES-DGA.md`, `docs/REGISTRO-PRUEBAS.md`, `docs/ACTA-REGRESION-OBSERVACIONES.md`.
- Datos reales en producción: unas 8.900 obras y unos 100 millones de mediciones desde 2018.
- No hay testimonios, métricas de uso ni estudios con usuarios; la analítica anónima recién empezó a recoger datos y no debe citarse como evidencia todavía.

## Product Principles

1. **El número simple primero, el dato exacto siempre alcanzable.** Cada gráfico debe poder leerse sin formación técnica, y detrás de él deben estar la tabla y la descarga con los valores exactos.
2. **Mostrar lo que no se sabe, con la razón.** Un año sin dato, una coordenada inválida o una base que despierta se explican; nunca se rellenan, se ocultan en silencio ni se leen como "cero".
3. **Lo oficial se distingue de lo calculado.** Lo que reporta el titular, lo autorizado en el derecho y lo que el sistema deriva (promedios, huso resuelto, extracción desde el totalizador) se presentan como cosas distintas y con su nota.
4. **Usable en cualquier pantalla y para cualquier persona.** El público general llega desde el celular y sin contexto: la interfaz funciona con teclado y lectores de pantalla y no depende del color para comunicar.
5. **Sobrio y verificable.** La identidad es institucional y calma; el dato es el protagonista.

## Accessibility & Inclusion

- Estándar requerido: **WCAG 2.1 AA**. No hay guía visual obligatoria adicional (por ejemplo, del sistema de diseño del Estado), y la identidad visual se decide dentro de ese marco.
- Los gráficos ofrecen vista de tabla como alternativa; los controles táctiles miden al menos 36 px; no se comunica información solo con color.
