/* ===========================================================================
   Optimización del modelo — Aguas Transparentes
   ---------------------------------------------------------------------------
   Motor: Azure SQL Database GP_S_Gen5_4 (serverless, 0.5-4 vCores, auto-pause
   60 min). Todo lo que sigue se midió contra la base el 2026-09-09.

   Espacio actual:
     dw.Mediciones_full   50.671 MB  (39.357 datos + 11.312 índices)
     dw.Datos              5.553 MB
     dw.Rows_Rechazados    1.890 MB
     dw.Series_Tiempo      1.745 MB  (392 datos + 1.350 índices)
     el resto                  3 MB

   Está dividido en tres etapas por riesgo. NO lo corras entero: cada etapa
   tiene su propia decisión y su propia ventana. Ejecutá bloque por bloque.
   =========================================================================== */


/* ###########################################################################
   ETAPA 1 — Redundancias demostrables. Sin decisión de por medio.
   ---------------------------------------------------------------------------
   Los dos índices de abajo son prefijos estrictos de otro índice existente:
   cualquier consulta que use uno puede usar el otro, con el mismo costo de
   búsqueda. Borrarlos no puede degradar ningún plan.

   Recupera 3.403 MB.
   ########################################################################### */

-- 1.a  IX_Mediciones_full_Codigo (3.171 MB) es prefijo de
--      IX_Mediciones_full_Codigo_Fecha, creado despues para que el preview
--      resuelva MIN/MAX de fecha sin ir al heap.
IF EXISTS (SELECT 1 FROM sys.indexes
           WHERE name='IX_Mediciones_full_Codigo'
             AND object_id=OBJECT_ID('dw.Mediciones_full'))
   AND EXISTS (SELECT 1 FROM sys.indexes
               WHERE name='IX_Mediciones_full_Codigo_Fecha'
                 AND object_id=OBJECT_ID('dw.Mediciones_full'))
    DROP INDEX IX_Mediciones_full_Codigo ON dw.Mediciones_full;
GO

-- 1.b  IX_Series_Tiempo_Coords (232 MB) tiene clave (UTM_NORTE, UTM_ESTE),
--      prefijo de IX_Series_Tiempo_Punto_Fecha (UTM_NORTE, UTM_ESTE, FECHA).
IF EXISTS (SELECT 1 FROM sys.indexes
           WHERE name='IX_Series_Tiempo_Coords'
             AND object_id=OBJECT_ID('dw.Series_Tiempo'))
   AND EXISTS (SELECT 1 FROM sys.indexes
               WHERE name='IX_Series_Tiempo_Punto_Fecha'
                 AND object_id=OBJECT_ID('dw.Series_Tiempo'))
    DROP INDEX IX_Series_Tiempo_Coords ON dw.Series_Tiempo;
GO

-- 1.c  dw.Test: 0 filas, 2 columnas, fuera del pipeline y de la API.
IF OBJECT_ID('dw.Test','U') IS NOT NULL DROP TABLE dw.Test;
GO


/* ###########################################################################
   ETAPA 2 — Requieren tu decisión. Cada bloque explica qué se pierde.
   ########################################################################### */

/* 2.a  dw.Datos — 5.553 MB, 65.396.049 filas.
   Ningún endpoint la consulta (verificado analizando api/routers/ completo) y
   sql/pipeline.sql la reconstruye entera en cada carga con SELECT DISTINCT
   sobre los 71,8 M de Mediciones_full. Es tiempo de carga y espacio a cambio
   de nada.
   QUÉ SE PIERDE: nada en el visualizador. Si alguien la consulta por fuera del
   backend (Power BI, notebooks, consultas manuales), eso sí se rompe.
   ACCIÓN ADICIONAL: borrar también su bloque en sql/pipeline.sql, o la próxima
   corrida la vuelve a crear. */
-- DROP TABLE dw.Datos;

/* 2.b  dw.Rows_Rechazados — 1.890 MB, 23.480.458 filas.
   Es la bitácora de lo que la ingesta descarta, con su motivo. Nadie la lee
   desde la API, pero tiene valor de auditoría: es la única evidencia de por
   qué una obra no aparece.
   NO recomiendo borrarla. Sí acotarla: hoy no tiene fecha, así que crece sin
   límite y no se puede purgar por antigüedad. Lo que corresponde es que la
   ingesta le agregue la fecha de carga y se retenga una ventana. */
-- ALTER TABLE dw.Rows_Rechazados ADD FECHA_CARGA datetime2 NULL;

/* 2.c  IX_temp_export — 1.812 MB, clave (REGION, FECHA_MEDICION).
   El nombre delata una tarea puntual. No está declarado en indicesv3.sql y
   ningún endpoint filtra por REGION sobre Mediciones_full.
   NO lo borres a ciegas: sys.dm_db_index_usage_stats vuelve vacío porque el
   auto-pause reinicia las estadísticas. Dejá la base sin pausarse unos días,
   corré la consulta de verificación de abajo, y si sigue en cero, borralo. */
-- SELECT i.name, s.user_seeks, s.user_scans, s.user_lookups, s.user_updates
-- FROM sys.dm_db_index_usage_stats s
-- JOIN sys.indexes i ON i.object_id=s.object_id AND i.index_id=s.index_id
-- WHERE s.database_id=DB_ID() AND i.name='IX_temp_export';
-- DROP INDEX IX_temp_export ON dw.Mediciones_full;


/* ###########################################################################
   ETAPA 3 — Estructural. Ventana de mantenimiento, no un martes cualquiera.
   ########################################################################### */

/* 3.a  Claves primarias en las tablas derivadas.
   Ninguna tabla del esquema tiene PK ni clave foránea: la integridad depende
   por completo de que el pipeline no se equivoque. Estas tres son chicas y
   añadirlas es barato.
   Ojo: Puntos_Mapa NO es única por punto — repite por canal de transmisión
   (7.778 filas para 6.098 puntos), así que el canal entra en la clave. */
-- ALTER TABLE dw.Puntos_Mapa ALTER COLUMN UTM_Norte bigint NOT NULL;
-- ALTER TABLE dw.Puntos_Mapa ALTER COLUMN UTM_Este  bigint NOT NULL;
-- ALTER TABLE dw.Puntos_Mapa ALTER COLUMN CANAL_TRANSMISION int NOT NULL;
-- ALTER TABLE dw.Puntos_Mapa ADD CONSTRAINT PK_Puntos_Mapa
--     PRIMARY KEY CLUSTERED (UTM_Norte, UTM_Este, CANAL_TRANSMISION);

/* 3.b  dw.Series_Tiempo: un índice agrupado en vez de cinco copias.
   La tabla son 392 MB de datos y 1.350 MB de índices, porque cada uno de los
   cuatro restantes incluye casi todas las columnas: son cuatro copias casi
   completas de la tabla.
   Un clustered index por punto y fecha vuelve la tabla misma el índice y
   permite adelgazar los tres por jerarquía, que dejan de necesitar INCLUDE. */
-- CREATE CLUSTERED INDEX CIX_Series_Tiempo ON dw.Series_Tiempo (UTM_NORTE, UTM_ESTE, FECHA_MEDICION);
-- DROP INDEX IX_Series_Tiempo_Punto_Fecha ON dw.Series_Tiempo;

/* 3.c  dw.Obra — la dimensión que falta.
   La tabla de origen trae ID_OBRA_CAPTACION y NOMBRE_OBRA, constantes por obra
   (verificado en OB-0202-591: 45.511 filas, un solo valor), además del titular
   y los campos de estado. Nada de eso se expone hoy, y por no tener dónde
   consultarlo rápido existe el parche de scripts/generar_top_usuarios.py.
   Una dimensión de ~6.100 filas resuelve el Top 10 sin scans, da el nombre y
   el estado de la obra, y le pone por fin un identificador al punto. */
-- IF OBJECT_ID('dw.Obra','U') IS NOT NULL DROP TABLE dw.Obra;
-- SELECT
--     ID_OBRA_CAPTACION,
--     MAX(CODIGO)                  AS CODIGO,
--     MAX(NOMBRE_OBRA)             AS NOMBRE_OBRA,
--     MAX(TIPO_OBRA)               AS TIPO_OBRA,
--     MAX(ESTADO_OBRA)             AS ESTADO_OBRA,
--     MAX(CAST(HABILITADA AS int)) AS HABILITADA,
--     MAX(NOMBRE_COMPLETO_USUARIO) AS NOMBRE_COMPLETO_USUARIO,
--     MAX(UTM_NORTE)               AS UTM_NORTE,
--     MAX(UTM_ESTE)                AS UTM_ESTE,
--     MAX(COD_CUENCA)              AS COD_CUENCA,
--     MAX(COD_SECTOR_SHA)          AS COD_SECTOR_SHA,
--     COUNT(*)                     AS N_MEDICIONES
-- INTO dw.Obra
-- FROM dw.Mediciones_full
-- WHERE ID_OBRA_CAPTACION IS NOT NULL
-- GROUP BY ID_OBRA_CAPTACION;
-- ALTER TABLE dw.Obra ALTER COLUMN ID_OBRA_CAPTACION int NOT NULL;
-- ALTER TABLE dw.Obra ADD CONSTRAINT PK_Obra PRIMARY KEY CLUSTERED (ID_OBRA_CAPTACION);
-- Antes de confiar en ella, comprobar que el ID es realmente 1:1 con la obra:
-- SELECT COUNT(*) AS obras, COUNT(DISTINCT CODIGO) AS codigos FROM dw.Obra;

/* 3.d  Columnstore en dw.Mediciones_full — la ganancia grande, y la más cara.
   39.357 MB de datos en un heap. Un clustered columnstore comprime este perfil
   de datos entre 5 y 10 veces y acelera los recorridos completos, que es
   exactamente lo que hace la descarga.
   COSTO: la construcción sobre 71,8 M de filas en 4 vCores es larga y NO
   admite RESUMABLE (solo los rowstore lo admiten), así que si se corta hay que
   empezar de nuevo. Requiere ventana de mantenimiento real.
   Los índices nonclustered sobre CODIGO siguen funcionando encima del CCI. */
-- CREATE CLUSTERED COLUMNSTORE INDEX CCI_Mediciones_full
--     ON dw.Mediciones_full WITH (ONLINE = ON, MAXDOP = 2);


/* ###########################################################################
   VERIFICACIÓN — antes y después
   ########################################################################### */
SELECT t.name AS tabla,
       SUM(a.total_pages)*8/1024 AS mb_total,
       SUM(CASE WHEN i.index_id>1 THEN a.total_pages ELSE 0 END)*8/1024 AS mb_indices
FROM sys.tables t
JOIN sys.indexes i ON i.object_id=t.object_id
JOIN sys.partitions p ON p.object_id=t.object_id AND p.index_id=i.index_id
JOIN sys.allocation_units a ON a.container_id=p.partition_id
GROUP BY t.name ORDER BY mb_total DESC;
