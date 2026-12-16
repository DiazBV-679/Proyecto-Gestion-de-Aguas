/* ===========================================================================
   09 — Regla NIVEL_FREATICO_MAX: nivel freático sobre 1.000 se anula
   ---------------------------------------------------------------------------
   El diccionario de datos de la DGA (docs/Diccionario Datos_MEE_Choapa_DGA.xlsx)
   pide: «Si aparece uno de más de mil, eliminar». En la base hay 202.370 filas de
   dw.Medicion con nivel_freatico > 1000 (máximo 2E+20), en ~300 obras.

   Qué hace, en este orden (todo en una transacción):
     1. Agrega la regla NIVEL_FREATICO_MAX (1000, ANULA_METRICA) a etl.Regla.
     2. Registra en dq.Rechazo cada lectura que se anula (nivel METRICA), con el
        id_carga_archivo de referencia de su carga (dw.Medicion guarda la carga,
        no el archivo).
     3. Las filas que quedarían sin ninguna métrica se BORRAN y se registran como
        SIN_METRICAS: es lo que haría el cargador con un archivo nuevo.
     4. El resto queda con nivel_freatico = NULL (la fila se conserva: tiene caudal,
        altura o totalizador).
     5. Verifica que lo anulado + lo borrado = lo que había, o revierte.
     6. Versión 9 del esquema.

   REQUIERE que 05_procedimientos.sql ya esté aplicado con este cambio (el
   procedimiento aplica la regla a las cargas nuevas): la versión 9 solo se
   registra si etl.usp_procesar_archivo la menciona.

   DESPUÉS: EXEC etl.usp_refrescar_api (api.Obra_Dia y api.Punto_Dia guardan el nivel
   ya agregado, ~340 s) y POST /api/cache/clear. PL_Carga_DGA espera la versión 8:
   subir el parámetro version_esquema a 9 en synapse-git y publicar desde Studio.

   Re-ejecutable: si no queda nada sobre el máximo, no cambia nada.
   =========================================================================== */

SET XACT_ABORT ON;
GO

BEGIN TRAN;

DECLARE @max float = 1000;
DECLARE @hoy date = CAST(SYSUTCDATETIME() AS date);

-- 1. La regla
IF NOT EXISTS (SELECT 1 FROM etl.Regla WHERE codigo = 'NIVEL_FREATICO_MAX')
    INSERT etl.Regla (codigo, vigente_desde, vigente_hasta, valor, accion, descripcion)
    VALUES ('NIVEL_FREATICO_MAX', @hoy, NULL, @max, 'ANULA_METRICA',
            N'Nivel freático sobre este valor se anula; el resto de la fila entra. Pedido por la DGA en el diccionario de datos');
ELSE
    SELECT @max = valor FROM etl.Regla
    WHERE codigo = 'NIVEL_FREATICO_MAX' AND vigente_desde <= @hoy AND (vigente_hasta IS NULL OR vigente_hasta > @hoy);

DECLARE @antes bigint = (SELECT COUNT_BIG(*) FROM dw.Medicion WHERE nivel_freatico > @max);
DECLARE @sin_metrica bigint = (SELECT COUNT_BIG(*) FROM dw.Medicion
    WHERE nivel_freatico > @max AND caudal IS NULL AND altura_limnimetrica IS NULL AND totalizador IS NULL);

-- 2. Registro de lo que se anula (la fila sigue en dw con otra métrica)
INSERT dq.Rechazo (id_carga_archivo, nivel, motivo, id_obra, codigo, fecha_medicion)
SELECT ref.id_carga_archivo, 'METRICA', 'NIVEL_FREATICO_MAX', m.id_obra, NULL, m.fecha_medicion
FROM dw.Medicion m
CROSS APPLY (SELECT MIN(ca.id_carga_archivo) AS id_carga_archivo
             FROM etl.Carga_Archivo ca WHERE ca.id_carga = m.id_carga) ref
WHERE m.nivel_freatico > @max
  AND (m.caudal IS NOT NULL OR m.altura_limnimetrica IS NOT NULL OR m.totalizador IS NOT NULL);

-- 3. Filas que quedarían vacías: se registran y se borran
INSERT dq.Rechazo (id_carga_archivo, nivel, motivo, id_obra, codigo, fecha_medicion)
SELECT ref.id_carga_archivo, 'FILA', 'SIN_METRICAS', m.id_obra, NULL, m.fecha_medicion
FROM dw.Medicion m
CROSS APPLY (SELECT MIN(ca.id_carga_archivo) AS id_carga_archivo
             FROM etl.Carga_Archivo ca WHERE ca.id_carga = m.id_carga) ref
WHERE m.nivel_freatico > @max
  AND m.caudal IS NULL AND m.altura_limnimetrica IS NULL AND m.totalizador IS NULL;

DELETE FROM dw.Medicion
WHERE nivel_freatico > @max
  AND caudal IS NULL AND altura_limnimetrica IS NULL AND totalizador IS NULL;
DECLARE @borradas bigint = @@ROWCOUNT;

-- 4. El resto: se anula solo el nivel
UPDATE dw.Medicion SET nivel_freatico = NULL WHERE nivel_freatico > @max;
DECLARE @anuladas bigint = @@ROWCOUNT;

-- 5. Cuadre
IF @borradas <> @sin_metrica OR @anuladas + @borradas <> @antes
BEGIN
    DECLARE @msg nvarchar(300) = CONCAT(N'No cuadra: antes ', @antes, N', anuladas ', @anuladas,
                                        N', borradas ', @borradas, N', esperadas sin métrica ', @sin_metrica);
    THROW 50090, @msg, 1;
END;

SELECT @max AS maximo, @antes AS filas_sobre_el_maximo, @anuladas AS nivel_anulado, @borradas AS filas_borradas;

COMMIT;
GO

-- 6. Versión 9, solo si el procedimiento de carga ya aplica la regla
IF NOT EXISTS (SELECT 1 FROM etl.Version_Esquema WHERE version = 9)
   AND OBJECT_DEFINITION(OBJECT_ID('etl.usp_procesar_archivo')) LIKE N'%NIVEL_FREATICO_MAX%'
   AND EXISTS (SELECT 1 FROM etl.Regla WHERE codigo = 'NIVEL_FREATICO_MAX')
    INSERT etl.Version_Esquema (version, descripcion)
    VALUES (9, N'Regla NIVEL_FREATICO_MAX en la carga y en lo ya cargado (sql/modelo/09 + 05)');
GO

/* Verificación:
   SELECT COUNT(*) FROM dw.Medicion WHERE nivel_freatico > 1000;   -- 0
   SELECT MAX(version) FROM etl.Version_Esquema;                    -- 9
   SELECT motivo, nivel, COUNT(*) FROM dq.Rechazo
   WHERE motivo IN ('NIVEL_FREATICO_MAX') OR (motivo = 'SIN_METRICAS') GROUP BY motivo, nivel; */
