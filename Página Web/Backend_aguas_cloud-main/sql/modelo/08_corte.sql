/* ===========================================================================
   08 — Corte: la API pasa a leer el modelo nuevo
   ---------------------------------------------------------------------------
   En UNA transacción, para cada una de las 9 tablas que lee la API:
     dw.<tabla>              -> dw.<tabla>_old      (sp_rename: se conserva intacta)
     stg_compat.<vista>      -> dw.<vista>          (ALTER SCHEMA TRANSFER)
   Dura segundos. Las consultas en curso terminan contra lo viejo; las
   siguientes leen las vistas. El backend no cambia.

   Revertir: 08b_revertir_corte.sql (también segundos). Las tablas *_old se
   borran recién después de H4, a mano.

   DESPUÉS DEL CORTE
   1. Vaciar la caché de la API: POST {PUBLIC_API_URL}/api/cache/clear. Cada
      instancia de la Function tiene su propia caché en memoria; las que no
      reciban el POST se renuevan solas en 5 min (datos) o 1 h (catálogos).
   2. Quedan PROHIBIDOS los scripts del modelo viejo, que reconstruían estas
      tablas con DROP + SELECT INTO: pipeline.sql, dw_usuario.sql,
      add_derechos_columns.sql, Actualizar_tablas.sql, indicesv3.sql,
      optimizacion_modelo.sql. Ya no hacen falta —el refresco de api va dentro
      de la carga— y contra una vista fallan, pero conviene no probarlo.
   3. El dataflow "ETL 09_10_2026" de Synapse escribía en dw.Mediciones_full,
      que ahora es una vista: no ejecutarlo.
   =========================================================================== */

SET XACT_ABORT ON;

/* ---------- Precondiciones: si alguna falla, no se toca nada ---------- */
DECLARE @tablas TABLE (nombre sysname PRIMARY KEY);
INSERT @tablas VALUES (N'Puntos_Mapa'), (N'Series_Tiempo'), (N'Cuenca_Stats'), (N'Filtros_Reactivos_Stats'),
                      (N'Cuencas_Regiones'), (N'Informante'), (N'Usuario'), (N'Usuario_Obra'), (N'Mediciones_full');

DECLARE @problemas nvarchar(max) = N'';

SELECT @problemas += N'Falta la tabla dw.' + nombre + N'. '
FROM @tablas WHERE OBJECT_ID(N'dw.' + nombre, N'U') IS NULL;

SELECT @problemas += N'Ya existe dw.' + nombre + N'_old (¿corte ya hecho?). '
FROM @tablas WHERE OBJECT_ID(N'dw.' + nombre + N'_old') IS NOT NULL;

SELECT @problemas += N'Falta la vista stg_compat.' + nombre + N'. '
FROM @tablas WHERE OBJECT_ID(N'stg_compat.' + nombre, N'V') IS NULL;

IF EXISTS (SELECT 1 FROM etl.Carga WHERE estado = 'EN_CURSO')
    SET @problemas += N'Hay una carga EN_CURSO. ';

IF NOT EXISTS (SELECT 1 FROM etl.Refresco_Api WHERE estado = 'OK')
   OR (SELECT TOP 1 estado FROM etl.Refresco_Api ORDER BY id_refresco DESC) <> 'OK'
    SET @problemas += N'El último refresco de api no terminó OK: ejecutar EXEC etl.usp_refrescar_api. ';

IF @problemas <> N''
BEGIN
    RAISERROR (N'Corte cancelado, no se cambió nada: %s', 16, 1, @problemas);
    RETURN;
END;

/* ---------- Corte ---------- */
BEGIN TRAN;
    DECLARE @nombre sysname = N'', @sql nvarchar(max);
    WHILE 1 = 1
    BEGIN
        SELECT TOP 1 @nombre = nombre FROM @tablas WHERE nombre > @nombre ORDER BY nombre;
        IF @@ROWCOUNT = 0 BREAK;

        SET @sql = N'EXEC sp_rename N''dw.' + @nombre + N''', N''' + @nombre + N'_old'';'
                 + N'ALTER SCHEMA dw TRANSFER stg_compat.' + QUOTENAME(@nombre) + N';';
        EXEC (@sql);
    END;
COMMIT;
GO

/* ---------- Verificación ---------- */
SELECT o.name AS objeto, o.type_desc AS tipo, SCHEMA_NAME(o.schema_id) AS esquema
FROM sys.objects o
WHERE SCHEMA_NAME(o.schema_id) = 'dw'
  AND (o.name IN ('Puntos_Mapa','Series_Tiempo','Cuenca_Stats','Filtros_Reactivos_Stats','Cuencas_Regiones',
                  'Informante','Usuario','Usuario_Obra','Mediciones_full')
       OR o.name LIKE '%[_]old')
ORDER BY o.name;
-- Esperado: 9 VIEW con el nombre productivo y 9 USER_TABLE terminadas en _old.

SELECT 'Puntos_Mapa' AS vista, COUNT(*) AS filas FROM dw.Puntos_Mapa
UNION ALL SELECT 'Cuenca_Stats', COUNT(*) FROM dw.Cuenca_Stats
UNION ALL SELECT 'Usuario', COUNT(*) FROM dw.Usuario;
-- Esperado: 10.984, 451 y 3.578 (o lo que haya dejado el último refresco).
