/* ===========================================================================
   05c — Migración: fechas de stg.Medicion_Carga como bigint (µs desde 1970)
   ---------------------------------------------------------------------------
   Para bases donde 02_staging.sql ya se ejecutó con las fechas en datetime2.
   La Copy de Synapse entrega las fechas de los parquet como INT64 (ver la
   nota en 02_staging.sql), así que la columna destino tiene que ser bigint.

   Orden: 05c (este) -> 05_procedimientos.sql (de nuevo: agrega la función
   etl.fn_us_a_datetime2, actualiza usp_procesar_archivo y registra la v3).

   stg es descartable (TRUNCATE en cada Copy): se vacía antes de cambiar tipos.
   =========================================================================== */

TRUNCATE TABLE stg.Medicion_Carga;
GO

/* datetime2 -> bigint no admite ALTER COLUMN (no hay conversión entre esos
   tipos, ni con la tabla vacía): se eliminan y se vuelven a crear. Quedan al
   final de la tabla; da igual, la Copy mapea por nombre. Cada columna por
   separado, para que el script se pueda re-ejecutar si se cortó a la mitad. */
IF COL_LENGTH('stg.Medicion_Carga', 'FECHA_MEDICION') IS NOT NULL
   AND (SELECT system_type_id FROM sys.columns WHERE object_id = OBJECT_ID('stg.Medicion_Carga') AND name = 'FECHA_MEDICION') <> TYPE_ID('bigint')
    ALTER TABLE stg.Medicion_Carga DROP COLUMN FECHA_MEDICION;
IF COL_LENGTH('stg.Medicion_Carga', 'FECHA_ORIGEN') IS NOT NULL
   AND (SELECT system_type_id FROM sys.columns WHERE object_id = OBJECT_ID('stg.Medicion_Carga') AND name = 'FECHA_ORIGEN') <> TYPE_ID('bigint')
    ALTER TABLE stg.Medicion_Carga DROP COLUMN FECHA_ORIGEN;
IF COL_LENGTH('stg.Medicion_Carga', 'FECHA_CAMBIO_ESTADO') IS NOT NULL
   AND (SELECT system_type_id FROM sys.columns WHERE object_id = OBJECT_ID('stg.Medicion_Carga') AND name = 'FECHA_CAMBIO_ESTADO') <> TYPE_ID('bigint')
    ALTER TABLE stg.Medicion_Carga DROP COLUMN FECHA_CAMBIO_ESTADO;
GO

IF COL_LENGTH('stg.Medicion_Carga', 'FECHA_MEDICION') IS NULL
    ALTER TABLE stg.Medicion_Carga ADD FECHA_MEDICION bigint NULL;
IF COL_LENGTH('stg.Medicion_Carga', 'FECHA_ORIGEN') IS NULL
    ALTER TABLE stg.Medicion_Carga ADD FECHA_ORIGEN bigint NULL;
IF COL_LENGTH('stg.Medicion_Carga', 'FECHA_CAMBIO_ESTADO') IS NULL
    ALTER TABLE stg.Medicion_Carga ADD FECHA_CAMBIO_ESTADO bigint NULL;
GO

SELECT name, TYPE_NAME(system_type_id) AS tipo
FROM sys.columns
WHERE object_id = OBJECT_ID('stg.Medicion_Carga')
  AND name IN ('FECHA_MEDICION', 'FECHA_ORIGEN', 'FECHA_CAMBIO_ESTADO');
