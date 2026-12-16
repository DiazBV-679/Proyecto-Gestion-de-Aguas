/* ===========================================================================
   06d — Extremos reales del día en api.Punto_Dia (esquema v8)
   ---------------------------------------------------------------------------
   Observaciones 4.3 y 4.9 (revisión DGA, sept. 2026): en las series por
   cuenca, subcuenca, subsubcuenca y SHAC, el mínimo y el máximo de cada día
   salían de MIN/MAX sobre la MEDIA diaria de cada punto. Una obra que marcó 0
   en algún momento del día, o un pico de 20 L/s, quedaba diluida en su
   promedio: en la cuenca Queule, nov. 2024, el mínimo daba 1,91 L/s y no 0.

   api.Obra_Dia ya guarda el mínimo y el máximo reales de cada (obra, día). Esto
   los lleva a Punto_Dia y a la vista Series_Tiempo, para que los routers pidan
   MIN(CAUDAL_MIN) y MAX(CAUDAL_MAX). El promedio no cambia: sigue ponderado por
   punto (DISENO-DESTINO §7.11, decisión 1).

   Orden de ejecución (los tres, en la misma ventana):
     1. este script            columnas nuevas + vista
     2. 06_api.sql             procedimiento de refresco que las llena + v8
     3. EXEC etl.usp_refrescar_api;   (3 a 5 min; hasta entonces van en NULL)
   Después: parámetro version_esquema = 8 en PL_Carga_DGA y Publish en Studio.

   Mientras corre el paso 3, las columnas están en NULL y el router cae al
   comportamiento anterior (ver el COALESCE en series_temporales.py).

   Re-ejecutable. Funciona antes o después del corte (08): la vista se
   modifica donde esté, en stg_compat o en dw.
   =========================================================================== */

/* ---------- 1. Columnas en las dos gemelas (SWITCH exige el mismo orden) ---------- */
IF COL_LENGTH('api.Punto_Dia', 'caudal_min') IS NULL
    ALTER TABLE api.Punto_Dia ADD caudal_min float NULL, caudal_max float NULL;
IF COL_LENGTH('etl.api_Punto_Dia', 'caudal_min') IS NULL
    ALTER TABLE etl.api_Punto_Dia ADD caudal_min float NULL, caudal_max float NULL;
GO

/* ---------- 2. Vista Series_Tiempo, en el esquema donde viva ----------
   Misma definición que 07_compatibilidad.sql, con las dos columnas al final. */
DECLARE @esquema sysname =
    CASE WHEN OBJECT_ID(N'dw.Series_Tiempo', N'V') IS NOT NULL THEN N'dw'
         WHEN OBJECT_ID(N'stg_compat.Series_Tiempo', N'V') IS NOT NULL THEN N'stg_compat' END;

IF @esquema IS NULL
    THROW 50080, N'No existe la vista Series_Tiempo ni en dw ni en stg_compat: aplicar 07 antes.', 1;

DECLARE @sql nvarchar(max) = N'
CREATE OR ALTER VIEW ' + QUOTENAME(@esquema) + N'.Series_Tiempo AS
SELECT
    p.cod_cuenca                                             AS COD_CUENCA,
    CAST(o.nom_cuenca AS varchar(300))                       AS NOM_CUENCA,
    p.cod_subcuenca                                          AS COD_SUBCUENCA,
    CAST(o.nom_subcuenca AS varchar(300))                    AS NOM_SUBCUENCA,
    p.cod_subsubcuenca                                       AS COD_SUBSUBCUENCA,
    CAST(o.nom_subsubcuenca AS varchar(300))                 AS NOM_SUBSUBCUENCA,
    o.utm_norte                                              AS UTM_NORTE,
    o.utm_este                                               AS UTM_ESTE,
    p.fecha                                                  AS FECHA_MEDICION,
    p.caudal_suma / NULLIF(p.caudal_n, 0)                    AS CAUDAL,
    p.altura_suma / NULLIF(p.altura_n, 0)                    AS ALTURA_LIMNIMETRICA,
    p.nivel_suma  / NULLIF(p.nivel_n, 0)                     AS NIVEL_FREATICO,
    TRY_CAST(p.totalizador_max AS bigint)                    AS TOTALIZADOR,
    p.caudal_min                                             AS CAUDAL_MIN,
    p.caudal_max                                             AS CAUDAL_MAX
FROM api.Punto_Dia p
JOIN api.Obra o ON o.id_obra = p.id_punto;';
EXEC (@sql);
SELECT @esquema AS vista_modificada_en;
GO

/* Verificación, después de 06_api.sql y del refresco:
   SELECT MAX(version) FROM etl.Version_Esquema;                       -- 8
   SELECT TOP 5 * FROM api.Punto_Dia WHERE caudal_min < caudal_suma / NULLIF(caudal_n, 0);
   -- Cuenca Queule, nov. 2024: el mínimo mensual debería ser 0 (observación 4.3).
*/
