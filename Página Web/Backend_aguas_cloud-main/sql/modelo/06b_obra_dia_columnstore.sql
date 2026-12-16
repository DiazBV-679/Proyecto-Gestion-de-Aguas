/* ===========================================================================
   06b — Migración: api.Obra_Dia pasa a columnstore agrupado
   ---------------------------------------------------------------------------
   Medido el 2026-11-04 con las vistas de compatibilidad: la serie de caudal
   de la cuenca 57 (1.220 obras, 942 mil días-obra) tardaba 2,1 s contra
   0,27 s en la tabla vieja, porque Obra_Dia en rowstore se recorría entera
   (38.209 páginas) en un solo hilo. Ver la nota en 06_api.sql.

   Para bases donde 06 ya se ejecutó con Obra_Dia en rowstore. Borra la tabla
   de api y su gemela de etl (la API todavía no las lee: el corte es 08), y
   06 las vuelve a crear con la definición nueva.

   Orden:
     1. este script
     2. 06_api.sql de nuevo (crea las dos Obra_Dia y registra la v6; el resto ya existe)
     3. EXEC etl.usp_refrescar_api;   (~3–5 min, vuelve a llenar todo)
   =========================================================================== */

IF EXISTS (SELECT 1 FROM sys.objects o JOIN sys.schemas s ON s.schema_id = o.schema_id
           WHERE s.name = 'dw' AND o.name = 'Puntos_Mapa_old')
    THROW 50080, N'El corte (08) ya se hizo: api.Obra_Dia está en uso. No borrar; migrar con SWITCH.', 1;

IF OBJECT_ID('api.Obra_Dia') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('api.Obra_Dia') AND type = 5)   -- 5 = columnstore agrupado
    DROP TABLE api.Obra_Dia;

IF OBJECT_ID('etl.api_Obra_Dia') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('etl.api_Obra_Dia') AND type = 5)
    DROP TABLE etl.api_Obra_Dia;
GO

SELECT name, OBJECT_ID('api.' + name) AS existe_en_api, OBJECT_ID('etl.api_' + name) AS existe_gemela
FROM (VALUES ('Obra_Dia')) v(name);
-- Esperado: las dos NULL. Seguir con 06_api.sql.
