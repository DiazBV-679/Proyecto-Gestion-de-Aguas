# Regresión automática: 2026-11-05_1530

API: `https://aguatrasparenteapi-h2d4gvbcfvcjfycr.eastus2-01.azurewebsites.net/api`

| Obs. | Caso | Estado | Evidencia |
|---|---|---|---|
| 1.2 | Juntas con nombre en el filtro | FALLA | 0 de 96 juntas con nombre; el resto se muestra como código |
| 1.5 | OB-0202-591 se dibuja una sola vez | PASA | 1 marcador(es) |
| 1.6 | OB-1501-62 y OB-1501-160 no tienen mediciones | INFO | 0 marcador(es) entre las dos (0 = siguen sin mediciones en las entregas) |
| 1.7 | Búsqueda exacta de OB-0202-1 | PASA | 1 resultado(s) |
| 1.8 | OB-1102-72 aparece al filtrar por la región de Aysén (11) | PASA | con región 11: 1; sin filtro: 1 |
| 1.10/1.11 | El límite se aplica después de ordenar por caudal | FALLA | mayor a menor: [125.32, 205.61, 8.11, 20.84, 10.77] |
| 1.12 | Filtro de caudal 402–598 L/s: todas las obras dentro del rango | FALLA | 35 obras, 6 fuera de rango [(5870436, 702604, 640.03), (5912592, 758924, 386.74), (6212910, 340717, 1497.87), (6366847, 353951, 953.1), (6976474, 362289, 362.13)] |
| 2.3 | OB-0301-550: estadísticas sobre mediciones (MEE: 2.026 registros, prom. 12,16, desv. 9,44) | INFO | registros 1366, promedio 15.0, desv. 7.43, 2020-01-01 a 2026-03-31 |
| 2.3 | OB-0503-2474 (MEE: 12.203 registros, prom. 82,89, máx. 36.201,1) | INFO | registros 894, promedio 86.25, máx. 2177.06 (un máximo menor puede ser un valor anulado por regla, 0.2) |
| 2.5 | OB-1102-72: inicio del periodo (MEE tiene datos antes del 23-06-2025) | INFO | 2025-06-24 a 2026-02-02; si sigue en 2025-06-23, falta en la entrega |
| 2.6 | OB-0303-548: periodo 10-12-2020 a 28-03-2026, sin corrimiento de un día | PASA | API: 2020-12-10 a 2026-03-28 (el frontend ya no resta un día) |
| 3.1 | Cuenca 73: resumen separado por tipo de extracción | PASA | superficial 13422.63 L/s, subterránea 8.85 L/s |
| 3.4 | Choapa subterránea: caudal total = promedio × N° de obras | FALLA | total 1189.52 vs 23.09 × 104 = 2401.36 |
| 4.3 | Queule, nov. 2024: el mínimo del mes es 0 | PASA | Rio Queule: mínimo 0.0 en 30 días |
| 4.4 | Queule, nov. 2024: están los días 2 y 3 | PASA | días con dato: 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30 |
| 4.7 | Top 10 usuarios de la cuenca 57 | PASA | 10 usuarios; primero: AGUAS ANDINAS |
| 4.8 | Análisis de SHAC 3 | INFO | {"obras_con_datos": 38, "total_mediciones": 657758, "caudal_total": 1449.3, "caudal_promedio": 37.19, "caudal_minimo": 0.0, "caudal_maximo": 164.0, "caudal_desviacion_estandar": 37.19} |
| 4.9 | Quebrada de la Concordia subterránea, jul. 2025 (MEE: prom. 3,35, mín. 0, máx. 20,42) | INFO | prom. 4.39, mín. 0.0, máx. 8.013750000000002 |
| 4.9 | Río Lluta superficial, ene. 2025 (MEE: prom. 152,22, mín. 0, máx. 429) | INFO | prom. 114.86, mín. 0.0, máx. 369.42105263157896 |
| 6.1/6.2 | OB-0202-1: derechos, titular y tipo | PASA | usuario 'Ricardo Bladimir Quiroz Nilo', tipo No informado, fuente del caudal None |
| 6.3 | OB-0302-93: CPA = 1,5 + 2,5 = 4 L/s | FALLA | OB-0302-93 no está en el mapa |
| 6.4 | Extracción anual de 7338160 / 576817 | INFO | 27 años, 15 sin dato (antes del corte: 27 y 15) |
| 7.1 | Descarga de OB-0202-1: columnas y filas | FALLA | 103 filas (antes del corte: 103); sin código SHAC: False; fecha: 'Fecha de medición' |
| 8.1 | SHAC Cadenas de Marchigüe | INFO | código 411: {"shac": 411, "estadisticas": {"obras_con_datos": 5, "total_mediciones": 102115, "caudal_total": 19.4, "caudal_promedio": 4.0, "caudal_minimo": 0.0, "caudal_maximo": 193.33, "caudal_desviacion_estandar": 0.8}} |
| 0.3 | OB-1501-168 está en el visualizador | FALLA | 0 marcador(es) |

## Verificación manual en la interfaz

| Obs. | Qué mirar | Resultado |
|---|---|---|
| 0.1 | Botón de información arriba a la derecha con el texto explicativo | |
| 0.4 | Logo DGA legible en el encabezado (placa blanca) | |
| 1.1 | Región ordenada de norte a sur: Arica y Parinacota primero, Magallanes al final | |
| 1.3 | El filtro se llama 'Naturaleza de la obra' | |
| 1.4 | 'Buscar código de obra' es el primer filtro | |
| 1.6 | La información inicial dice que las obras sin extracciones en MEE no están | |
| 1.9 | Dice 'Servicio Sanitario Rural' (filtro, panel del punto y descarga) | |
| 1.10 | 'Ordenar por caudal' explica que decide qué obras entran sobre el límite | |
| 1.11 | 'Cantidad de puntos límite' explica cómo se eligen las obras | |
| 1.13 | El botón dice 'Consultar Obra de captación' | |
| 2.1 | 'Tipo de transmisión' con el valor en palabras | |
| 2.2 | Indicadores rotulados como históricos / periodo indicado | |
| 2.4 | El popup ya no muestra 'Caudal prom. histórico' ni 'Nº mediciones históricas' | |
| 3.1 | Selector superficial / subterránea en el panel de cuenca, sin 'Todos' | |
| 4.1 | Ningún gráfico mezcla superficial con subterránea | |
| 4.2 | No aparece 'Totalizador máx' en los gráficos | |
| 4.5 | No existe el gráfico de altura limnimétrica mensual | |
| 4.6 | Nivel freático solo en subterránea | |
| 5.1 | 'Coordenadas' en UTM WGS84 con el huso | |
| 5.2 | Dice 'SHAC', no 'Sector SHAC' | |
| 5.3 | Junta por nombre (o 'Código N (sin nombre en el catálogo)'); sin 'Participa' ni 'Representa' | |
| 5.4 | 'Tipo de transmisión' en el panel del punto | |
| 5.5 | OB-0202-304: los caudales cero se muestran como 0, no como guion | |
| 5.6 | No aparece 'Último Informante' | |
| 6.3 | Sección rotulada 'CPA (L/s)' solo si viene del catálogo; si no, 'registrado por el usuario' | |
| 6.4 | Volumen anual permitido 'No informado' (no calculado); el gráfico sin línea de permitido | |
| 6.5 | Rediseño de la sección de derechos (DAA vinculados, CBR, otros): bloqueado por datos de DTI | |
| 7.1 | Descarga: 'Fecha y hora de medición' con hora; región por nombre; huso 18S/19S; sin código SHAC | |
