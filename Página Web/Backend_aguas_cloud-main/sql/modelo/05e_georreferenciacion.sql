/* ===========================================================================
   05e — Georreferenciación de dw.Obra
   ---------------------------------------------------------------------------
   El script scripts/georreferenciar_obras.py calcula, por obra:
     huso_resuelto      18 o 19 (el HUSO de la DGA viene como 1/2 y no es confiable)
     lat, lon           WGS84, con el mismo módulo que usa el frontend
                        (frontend-aguas/src/utils/utmConverter.js)
     coordenada_valida  1 si cae dentro de alguna cuenca BNA de la DGA,
                        0 si cae fuera o no tiene coordenada
   y lo deja en stg.Obra_Geo. Este procedimiento lo pasa a dw.Obra.

   Por qué fuera de SQL: la máscara son los polígonos BNA a resolución
   completa (6,8 MB) y la conversión tiene que ser idéntica a la del mapa.

   Carrera con una carga: el script anota la coordenada con la que calculó.
   Si una carga la cambió entre medio (usp_procesar_archivo ya deja la
   georreferenciación en NULL cuando cambia la coordenada), esa obra no se
   actualiza y queda pendiente para la próxima corrida.
   =========================================================================== */

IF COL_LENGTH('stg.Obra_Geo', 'utm_norte') IS NULL
    ALTER TABLE stg.Obra_Geo ADD utm_norte bigint NULL, utm_este bigint NULL;
GO

CREATE OR ALTER PROCEDURE etl.usp_aplicar_georreferenciacion
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @recibidas int = (SELECT COUNT(*) FROM stg.Obra_Geo);

    BEGIN TRAN;
        UPDATE o SET
            huso_resuelto     = g.huso_resuelto,
            lat               = g.lat,
            lon               = g.lon,
            coordenada_valida = g.coordenada_valida
        FROM dw.Obra o
        JOIN stg.Obra_Geo g ON g.id_obra = o.id_obra
        WHERE EXISTS (SELECT o.utm_norte, o.utm_este INTERSECT SELECT g.utm_norte, g.utm_este);   -- igualdad que trata NULL = NULL
        DECLARE @aplicadas int = @@ROWCOUNT;

        DELETE stg.Obra_Geo;
    COMMIT;

    SELECT @recibidas AS recibidas,
           @aplicadas AS aplicadas,
           @recibidas - @aplicadas AS omitidas_coordenada_cambio,
           SUM(CASE WHEN coordenada_valida = 1 THEN 1 ELSE 0 END) AS validas,
           SUM(CASE WHEN coordenada_valida = 0 THEN 1 ELSE 0 END) AS fuera_de_cuenca,
           SUM(CASE WHEN coordenada_valida IS NULL THEN 1 ELSE 0 END) AS sin_evaluar
    FROM dw.Obra;
END;
GO
