/* ===========================================================================
   05d — Migración: payload de dq.Rechazo comprimido + limpieza de staging
   ---------------------------------------------------------------------------
   Medido el 2026-11-04, después de cargar las dos entregas: dq.Rechazo ocupaba
   7,6 GB, unos 8 KB por fila, porque el JSON de las 96 columnas en nvarchar
   llena casi una página. Con COMPRESS (gzip) baja a una fracción de eso.

   Después de esta migración:
     payload_gz  varbinary(max)  lo que se guarda (COMPRESS del JSON)
     payload     calculada       CAST(DECOMPRESS(payload_gz) AS nvarchar(max)),
                                 para leerlo igual que antes:
                                 SELECT JSON_VALUE(payload, '$.CODIGO') ...

   Orden: 05d (este) -> 05_procedimientos.sql de nuevo (escribe en payload_gz,
   limpia stg al terminar y registra la v4) -> pipeline con version_esquema 4.

   Re-ejecutable: cada paso revisa si ya se hizo. Si se corta a mitad de la
   copia, volver a ejecutarlo sigue desde donde quedó.

   Duración estimada: 15–30 min en total, en varias ejecuciones de ~4 min
   si se usa el editor de consultas del portal (corta a los 5 min).
   =========================================================================== */

/* 0. stg conserva el último archivo cargado (16 GB). No hace falta: la Copy
      la trunca antes de cada archivo y los rechazos ya están en dq. */
TRUNCATE TABLE stg.Medicion_Carga;
TRUNCATE TABLE stg.Derecho_Carga;
GO

/* 1. Columna nueva */
IF COL_LENGTH('dq.Rechazo', 'payload_gz') IS NULL
    ALTER TABLE dq.Rechazo ADD payload_gz varbinary(max) NULL;
GO

/* 2. Copiar comprimido, por lotes de id_rechazo (cada lote se confirma solo,
      para no llenar el log). Con PRESUPUESTO DE TIEMPO: el editor de
      consultas del portal corta a los 5 min, así que cada ejecución trabaja
      ~4 min y termina limpia; volver a ejecutar el script sigue donde quedó.
      Solo mientras payload siga siendo la columna original. */
IF COLUMNPROPERTY(OBJECT_ID('dq.Rechazo'), 'payload', 'IsComputed') = 0
BEGIN
    DECLARE @desde bigint = (SELECT MIN(id_rechazo) FROM dq.Rechazo WHERE payload IS NOT NULL),
            @hasta bigint = (SELECT MAX(id_rechazo) FROM dq.Rechazo),
            @lote  bigint = 20000,
            @t0    datetime2 = SYSUTCDATETIME(),
            @presupuesto_s int = 3600;   -- en el editor del portal: 230 (corta a los 5 min)
    WHILE @desde <= @hasta AND DATEDIFF(second, @t0, SYSUTCDATETIME()) < @presupuesto_s
    BEGIN
        EXEC sp_executesql N'
            UPDATE dq.Rechazo
            SET payload_gz = COMPRESS(payload), payload = NULL
            WHERE id_rechazo >= @d AND id_rechazo < @d + @l AND payload IS NOT NULL;',
            N'@d bigint, @l bigint', @desde, @lote;
        SET @desde += @lote;
    END;
END;
GO

/* 3. Cuando ya no queda nada sin comprimir: la columna original se elimina y
      se reemplaza por la calculada, con el mismo nombre. Si todavía quedan
      filas, se salta (ver el estado al final y volver a ejecutar). */
IF COLUMNPROPERTY(OBJECT_ID('dq.Rechazo'), 'payload', 'IsComputed') = 0
   AND NOT EXISTS (SELECT 1 FROM dq.Rechazo WHERE payload IS NOT NULL)
    ALTER TABLE dq.Rechazo DROP COLUMN payload;
GO

IF COL_LENGTH('dq.Rechazo', 'payload') IS NULL
    ALTER TABLE dq.Rechazo ADD payload AS CAST(DECOMPRESS(payload_gz) AS nvarchar(max));
GO

/* 4. Devolver el espacio. DROP COLUMN no libera las páginas; REORGANIZE con
      LOB_COMPACTION sí, y a diferencia de REBUILD, si se corta (límite de
      5 min) conserva lo avanzado: volver a ejecutar el script continúa. */
IF COLUMNPROPERTY(OBJECT_ID('dq.Rechazo'), 'payload', 'IsComputed') = 1
    ALTER INDEX PK_Rechazo ON dq.Rechazo REORGANIZE WITH (LOB_COMPACTION = ON);
GO

/* 5. La regla de fecha futura se mide contra la fecha de la ENTREGA, no
      contra el día en que se ejecuta la carga: así reprocesar una entrega
      vieja da el mismo resultado que cargarla el día que llegó. */
UPDATE etl.Regla
SET descripcion = N'Días de tolerancia sobre la fecha de la entrega (etl.Entrega.fecha_entrega). Ver docs/PREGUNTAS-OSCAR.md §4'
WHERE codigo = 'FECHA_MEDICION_FUTURA';
GO

-- Estado: si "migracion" no dice COMPLETA, volver a ejecutar el script.
SELECT CASE WHEN COLUMNPROPERTY(OBJECT_ID('dq.Rechazo'), 'payload', 'IsComputed') = 1
            THEN 'COMPLETA' ELSE 'EN CURSO: volver a ejecutar' END AS migracion,
       (SELECT COUNT_BIG(*) FROM dq.Rechazo WHERE payload_gz IS NOT NULL) AS filas_comprimidas;

-- Verificación: tamaño y que el payload se lea igual que antes
SELECT t.name, SUM(a.used_pages) * 8 / 1024 AS mb
FROM sys.tables t
JOIN sys.partitions p ON p.object_id = t.object_id
JOIN sys.allocation_units a ON a.container_id = p.partition_id
WHERE t.object_id IN (OBJECT_ID('dq.Rechazo'), OBJECT_ID('stg.Medicion_Carga'))
GROUP BY t.name;

SELECT TOP 3 id_rechazo, motivo, JSON_VALUE(payload, '$.CODIGO') AS codigo_json, codigo,
       DATALENGTH(payload_gz) AS bytes_gz, DATALENGTH(payload) AS bytes_json
FROM dq.Rechazo
WHERE nivel = 'FILA'
ORDER BY id_rechazo DESC;
