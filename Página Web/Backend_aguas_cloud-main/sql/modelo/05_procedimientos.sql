/* ===========================================================================
   05 — Procedimientos de carga
   ---------------------------------------------------------------------------
   Los llama el pipeline de Synapse PL_Carga_DGA, en este orden:

     etl.usp_verificar_version  @esperada                      -- aborta si la base no es la del repo
     etl.usp_iniciar_carga      @carpeta, @fecha_entrega, ...  -> @id_carga
     por cada archivo:
       etl.usp_registrar_archivo  @id_carga, @ruta, ...        -> @id_carga_archivo, @ya_procesado
       (si no fue procesado) Copy parquet -> stg.*  (TRUNCATE antes)
       etl.usp_procesar_archivo   @id_carga_archivo            -- mediciones
       etl.usp_cargar_derechos    @id_carga_archivo            -- catálogo de derechos
     etl.usp_cerrar_carga       @id_carga                      -- reconcilia, refresca api, marca OK

   Propiedades:
   - IDEMPOTENTE. Reprocesar un archivo no cambia nada: el MERGE solo
     reemplaza una fila si la nueva gana estrictamente (FECHA_ORIGEN más
     reciente, o la misma y una entrega más reciente).
   - FALLA CON RUIDO. Más rechazos que el umbral, o conteos que no cuadran,
     dejan el archivo y la corrida en FALLIDA y lanzan error: el pipeline se
     detiene y api no se refresca.
   - TRANSACCIONES POR LOTE de obras, no por archivo: 13 M de filas en una sola
     transacción llenarían el log. Un fallo a mitad de archivo deja lotes ya
     aplicados, y reprocesar el archivo completa el resto sin duplicar.

   Orden de precedencia entre filas del mismo (obra, instante): ver 04_hecho.sql.
   =========================================================================== */

/* Fechas del parquet: microsegundos desde 1970-01-01 (ver 02_staging.sql).
   Se descompone en días + resto porque DATEADD recibe int: con microsegundos
   o segundos directos desborda (el origen trae años desde el 0006). */
CREATE OR ALTER FUNCTION etl.fn_us_a_datetime2 (@us bigint)
RETURNS datetime2(7)
WITH SCHEMABINDING
AS
BEGIN
    IF @us IS NULL RETURN NULL;
    DECLARE @dias bigint = @us / 86400000000, @resto bigint = @us % 86400000000;
    IF @resto < 0 SELECT @dias = @dias - 1, @resto = @resto + 86400000000;
    IF @dias NOT BETWEEN -719162 AND 2932896 RETURN NULL;   -- fuera de 0001-01-01 .. 9999-12-31
    RETURN DATEADD(microsecond, CAST(@resto % 1000000 AS int),
           DATEADD(second, CAST(@resto / 1000000 AS int),
           DATEADD(day, CAST(@dias AS int), CAST('1970-01-01' AS datetime2(7)))));
END;
GO

CREATE OR ALTER PROCEDURE etl.usp_verificar_version
    @esperada int
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @actual int = (SELECT MAX(version) FROM etl.Version_Esquema);
    IF @actual IS NULL OR @actual <> @esperada
    BEGIN
        DECLARE @msg nvarchar(400) = CONCAT(N'Versión de esquema ', ISNULL(CAST(@actual AS nvarchar(10)), N'(ninguna)'),
                                            N'; el pipeline espera ', @esperada, N'. Aplicar los scripts de sql/modelo que falten.');
        THROW 50010, @msg, 1;
    END;
END;
GO

CREATE OR ALTER PROCEDURE etl.usp_iniciar_carga
    @carpeta          nvarchar(400),
    @fecha_entrega    date = NULL,   -- NULL: la ya registrada, o la de hoy si la carpeta es nueva (trigger)
    @run_id_pipeline  nvarchar(100) = NULL,
    @id_carga         int = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @id_entrega int = (SELECT id_entrega FROM etl.Entrega WHERE carpeta = @carpeta);
    IF @id_entrega IS NULL
    BEGIN
        INSERT etl.Entrega (carpeta, fecha_entrega)
        VALUES (@carpeta, ISNULL(@fecha_entrega, CAST(SYSUTCDATETIME() AS date)));
        SET @id_entrega = SCOPE_IDENTITY();
    END
    ELSE IF @fecha_entrega IS NOT NULL
         AND (SELECT fecha_entrega FROM etl.Entrega WHERE id_entrega = @id_entrega) <> @fecha_entrega
        THROW 50011, N'La carpeta ya está registrada con otra fecha de entrega. Corregir etl.Entrega a mano si es intencional.', 1;

    INSERT etl.Carga (id_entrega, run_id_pipeline) VALUES (@id_entrega, @run_id_pipeline);
    SET @id_carga = SCOPE_IDENTITY();
    SELECT @id_carga AS id_carga;   -- para la actividad Lookup / Stored Procedure del pipeline
END;
GO

/* Un archivo ya procesado con éxito (misma ruta, tamaño y etag) no se vuelve a
   procesar: @ya_procesado = 1 y el pipeline se lo salta. Si cambió el
   contenido (otro etag), se procesa de nuevo: el MERGE resuelve. */
CREATE OR ALTER PROCEDURE etl.usp_registrar_archivo
    @id_carga          int,
    @ruta              nvarchar(800),
    @tamano_bytes      bigint = NULL,
    @etag              nvarchar(200) = NULL,
    @tipo              varchar(20),
    @id_carga_archivo  int = NULL OUTPUT,
    @ya_procesado      bit = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET @ya_procesado = CASE WHEN EXISTS (
        SELECT 1 FROM etl.Carga_Archivo
        WHERE ruta = @ruta AND estado = 'OK'
          AND ISNULL(tamano_bytes, -1) = ISNULL(@tamano_bytes, -1)
          AND ISNULL(etag, N'') = ISNULL(@etag, N'')) THEN 1 ELSE 0 END;

    IF @ya_procesado = 1
        SET @id_carga_archivo = NULL;
    ELSE
    BEGIN
        INSERT etl.Carga_Archivo (id_carga, ruta, tamano_bytes, etag, tipo)
        VALUES (@id_carga, @ruta, @tamano_bytes, @etag, @tipo);
        SET @id_carga_archivo = SCOPE_IDENTITY();
    END;
    SELECT @id_carga_archivo AS id_carga_archivo, @ya_procesado AS ya_procesado;
END;
GO

/* ===========================================================================
   Mediciones: stg.Medicion_Carga -> dimensiones + dw.Medicion
   =========================================================================== */
CREATE OR ALTER PROCEDURE etl.usp_procesar_archivo
    @id_carga_archivo  int,
    @obras_por_lote    int = 200
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @id_carga int, @fecha_entrega date, @hoy date = CAST(SYSUTCDATETIME() AS date);
    SELECT @id_carga = ca.id_carga, @fecha_entrega = e.fecha_entrega
    FROM etl.Carga_Archivo ca
    JOIN etl.Carga c   ON c.id_carga = ca.id_carga
    JOIN etl.Entrega e ON e.id_entrega = c.id_entrega
    WHERE ca.id_carga_archivo = @id_carga_archivo;
    IF @id_carga IS NULL THROW 50020, N'id_carga_archivo inexistente', 1;

    -- Reglas vigentes
    DECLARE @anio_min int, @tol_futura int, @cau_neg float, @cau_sub float, @cau_sup float,
            @tot_neg float, @tot_max float, @niv_max float, @umbral float;
    SELECT
        @anio_min   = MAX(CASE WHEN codigo = 'FECHA_MEDICION_ANIO_MIN' THEN valor END),
        @tol_futura = MAX(CASE WHEN codigo = 'FECHA_MEDICION_FUTURA'   THEN valor END),
        @cau_neg    = MAX(CASE WHEN codigo = 'CAUDAL_NEGATIVO'         THEN valor END),
        @cau_sub    = MAX(CASE WHEN codigo = 'CAUDAL_MAX_SUBTERRANEO'  THEN valor END),
        @cau_sup    = MAX(CASE WHEN codigo = 'CAUDAL_MAX_SUPERFICIAL'  THEN valor END),
        @tot_neg    = MAX(CASE WHEN codigo = 'TOTALIZADOR_NEGATIVO'    THEN valor END),
        @tot_max    = MAX(CASE WHEN codigo = 'TOTALIZADOR_MAX'         THEN valor END),
        @niv_max    = MAX(CASE WHEN codigo = 'NIVEL_FREATICO_MAX'      THEN valor END),
        @umbral     = MAX(CASE WHEN codigo = 'UMBRAL_RECHAZO_PCT'      THEN valor END)
    FROM etl.Regla
    WHERE vigente_desde <= @hoy AND (vigente_hasta IS NULL OR vigente_hasta > @hoy);
    -- Contra la fecha de la entrega, no la de ejecución: reprocesar una entrega
    -- vieja da lo mismo que cargarla el día que llegó (v4).
    DECLARE @limite_futuro datetime2(3) = DATEADD(day, @tol_futura, CAST(@fecha_entrega AS datetime2(3)));

    BEGIN TRY
        DECLARE @leidas bigint = (SELECT COUNT_BIG(*) FROM stg.Medicion_Carga);

        /* ---------- 1. Validación ---------- */
        -- Una fila de trabajo por fila de stg, con las métricas ya anuladas
        -- según las reglas y el primer motivo de rechazo de fila, si hay.
        DROP TABLE IF EXISTS #m;
        SELECT
            s.id_fila,
            s.ID_OBRA_CAPTACION                                   AS id_obra,
            CAST(etl.fn_us_a_datetime2(s.FECHA_MEDICION) AS datetime2(3)) AS fecha_medicion,
            CASE WHEN YEAR(etl.fn_us_a_datetime2(s.FECHA_ORIGEN)) >= 1900
                 THEN CAST(etl.fn_us_a_datetime2(s.FECHA_ORIGEN) AS datetime2(0)) END AS fecha_origen,   -- inválida -> NULL, nunca rechaza
            CAST(s.CANAL_TRANSMISION AS tinyint)                  AS canal_transmision,
            CAST(s.TIPO_MEDICION AS tinyint)                      AS tipo_medicion,
            CASE WHEN s.CAUDAL < @cau_neg THEN NULL
                 WHEN s.NATURALEZA = 1 AND s.CAUDAL > @cau_sub THEN NULL
                 WHEN s.NATURALEZA = 2 AND s.CAUDAL > @cau_sup THEN NULL
                 ELSE s.CAUDAL END                                AS caudal,
            s.ALTURA_LIMNIMETRICA                                 AS altura_limnimetrica,
            CASE WHEN s.NIVEL_FREATICO > @niv_max THEN NULL
                 ELSE s.NIVEL_FREATICO END                        AS nivel_freatico,
            CASE WHEN s.TOTALIZADOR < @tot_neg OR s.TOTALIZADOR > @tot_max THEN NULL
                 ELSE s.TOTALIZADOR END                           AS totalizador,
            s.ID_INFORMANTE                                       AS id_informante,
            CASE WHEN s.CAUDAL < @cau_neg THEN 'CAUDAL_NEGATIVO'
                 WHEN s.NATURALEZA = 1 AND s.CAUDAL > @cau_sub THEN 'CAUDAL_MAX_SUBTERRANEO'
                 WHEN s.NATURALEZA = 2 AND s.CAUDAL > @cau_sup THEN 'CAUDAL_MAX_SUPERFICIAL' END AS anula_caudal,
            CASE WHEN s.TOTALIZADOR < @tot_neg THEN 'TOTALIZADOR_NEGATIVO'
                 WHEN s.TOTALIZADOR > @tot_max THEN 'TOTALIZADOR_MAX' END                       AS anula_totalizador,
            CASE WHEN s.NIVEL_FREATICO > @niv_max THEN 'NIVEL_FREATICO_MAX' END                 AS anula_nivel,
            CAST(NULL AS varchar(50))                             AS motivo
        INTO #m
        FROM stg.Medicion_Carga s;

        UPDATE #m SET motivo =
            CASE WHEN id_obra IS NULL                                  THEN 'OBRA_SIN_ID'
                 WHEN fecha_medicion IS NULL                           THEN 'FECHA_MEDICION_NULA'
                 WHEN YEAR(fecha_medicion) < @anio_min                 THEN 'FECHA_MEDICION_ANIO_MIN'
                 WHEN fecha_medicion > @limite_futuro                  THEN 'FECHA_MEDICION_FUTURA'
                 WHEN caudal IS NULL AND altura_limnimetrica IS NULL
                  AND nivel_freatico IS NULL AND totalizador IS NULL   THEN 'SIN_METRICAS' END;

        -- CODIGO nulo también deja la fila sin obra: dw.Obra lo exige
        UPDATE m SET motivo = 'OBRA_SIN_ID'
        FROM #m m JOIN stg.Medicion_Carga s ON s.id_fila = m.id_fila
        WHERE m.motivo IS NULL AND NULLIF(LTRIM(RTRIM(s.CODIGO)), N'') IS NULL;

        -- Rechazos de fila, con la fila completa en JSON para reprocesar.
        -- Comprimido (v4): sin comprimir ocupaba ~8 KB por fila. Se lee por la
        -- columna calculada dq.Rechazo.payload (ver 05d).
        INSERT dq.Rechazo (id_carga_archivo, nivel, motivo, id_obra, codigo, fecha_medicion, payload_gz)
        SELECT @id_carga_archivo, 'FILA', m.motivo, m.id_obra, s.CODIGO, m.fecha_medicion,
               COMPRESS((SELECT s.* FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES))
        FROM #m m JOIN stg.Medicion_Carga s ON s.id_fila = m.id_fila
        WHERE m.motivo IS NOT NULL;
        DECLARE @rechazadas bigint = @@ROWCOUNT;

        -- Anulaciones de métrica en filas que sí entran (sin payload: la fila está en dw)
        INSERT dq.Rechazo (id_carga_archivo, nivel, motivo, id_obra, codigo, fecha_medicion)
        SELECT @id_carga_archivo, 'METRICA', x.motivo, m.id_obra, NULL, m.fecha_medicion
        FROM #m m
        CROSS APPLY (VALUES (m.anula_caudal), (m.anula_totalizador), (m.anula_nivel)) x (motivo)
        WHERE m.motivo IS NULL AND x.motivo IS NOT NULL;
        DECLARE @anuladas bigint = @@ROWCOUNT;

        IF @leidas > 0 AND @rechazadas * 100.0 / @leidas > @umbral
        BEGIN
            DECLARE @msg_umbral nvarchar(400) = CONCAT(N'Rechazo de ', CAST(@rechazadas * 100.0 / @leidas AS decimal(6,2)),
                N' % supera el umbral de ', @umbral, N' %. Ver dq.Rechazo, id_carga_archivo = ', @id_carga_archivo);
            THROW 50021, @msg_umbral, 1;
        END;

        DELETE #m WHERE motivo IS NOT NULL;

        /* ---------- 2. Dimensiones ---------- */
        -- Atributos vigentes de la obra: los de su medición válida más reciente en este archivo
        DROP TABLE IF EXISTS #obra;
        SELECT s.*, m.fecha_medicion AS fecha_atributos
        INTO #obra
        FROM (
            SELECT id_fila, fecha_medicion,
                   ROW_NUMBER() OVER (PARTITION BY id_obra ORDER BY fecha_medicion DESC, id_fila DESC) AS rn
            FROM #m
        ) m
        JOIN stg.Medicion_Carga s ON s.id_fila = m.id_fila
        WHERE m.rn = 1;

        BEGIN TRANSACTION;

        MERGE dw.Cuenca AS t
        USING (SELECT COD_CUENCA, MAX(NOM_CUENCA) AS nom FROM #obra WHERE COD_CUENCA IS NOT NULL GROUP BY COD_CUENCA) AS s
        ON t.cod_cuenca = s.COD_CUENCA
        WHEN MATCHED AND s.nom IS NOT NULL AND ISNULL(t.nom_cuenca, N'') <> s.nom THEN UPDATE SET nom_cuenca = s.nom
        WHEN NOT MATCHED THEN INSERT (cod_cuenca, nom_cuenca) VALUES (s.COD_CUENCA, s.nom);

        MERGE dw.Subcuenca AS t
        USING (SELECT COD_SUBCUENCA, MAX(COD_CUENCA) AS cc, MAX(NOM_SUBCUENCA) AS nom FROM #obra WHERE COD_SUBCUENCA IS NOT NULL GROUP BY COD_SUBCUENCA) AS s
        ON t.cod_subcuenca = s.COD_SUBCUENCA
        WHEN MATCHED THEN UPDATE SET cod_cuenca = ISNULL(s.cc, t.cod_cuenca), nom_subcuenca = ISNULL(s.nom, t.nom_subcuenca)
        WHEN NOT MATCHED THEN INSERT (cod_subcuenca, cod_cuenca, nom_subcuenca) VALUES (s.COD_SUBCUENCA, s.cc, s.nom);

        MERGE dw.Subsubcuenca AS t
        USING (SELECT COD_SUBSUBCUENCA, MAX(COD_SUBCUENCA) AS cs, MAX(NOM_SUBSUBCUENCA) AS nom FROM #obra WHERE COD_SUBSUBCUENCA IS NOT NULL GROUP BY COD_SUBSUBCUENCA) AS s
        ON t.cod_subsubcuenca = s.COD_SUBSUBCUENCA
        WHEN MATCHED THEN UPDATE SET cod_subcuenca = ISNULL(s.cs, t.cod_subcuenca), nom_subsubcuenca = ISNULL(s.nom, t.nom_subsubcuenca)
        WHEN NOT MATCHED THEN INSERT (cod_subsubcuenca, cod_subcuenca, nom_subsubcuenca) VALUES (s.COD_SUBSUBCUENCA, s.cs, s.nom);

        MERGE dw.Sector_Sha AS t
        USING (SELECT COD_SECTOR_SHA, MAX(SECTOR_SHA) AS nom, MAX(COD_ACUIFERO) AS ca, MAX(NOM_ACUIFERO) AS na FROM #obra WHERE COD_SECTOR_SHA IS NOT NULL GROUP BY COD_SECTOR_SHA) AS s
        ON t.cod_sector_sha = s.COD_SECTOR_SHA
        WHEN MATCHED THEN UPDATE SET sector_sha = ISNULL(s.nom, t.sector_sha), cod_acuifero = ISNULL(s.ca, t.cod_acuifero), nom_acuifero = ISNULL(s.na, t.nom_acuifero)
        WHEN NOT MATCHED THEN INSERT (cod_sector_sha, sector_sha, cod_acuifero, nom_acuifero) VALUES (s.COD_SECTOR_SHA, s.nom, s.ca, s.na);

        MERGE dw.Fuente_Superficial AS t
        USING (SELECT COD_FUENTE_SUPERFICIAL, MAX(NOM_FUENTE_SUPERFICIAL) AS nom FROM #obra WHERE COD_FUENTE_SUPERFICIAL IS NOT NULL GROUP BY COD_FUENTE_SUPERFICIAL) AS s
        ON t.cod_fuente_superficial = s.COD_FUENTE_SUPERFICIAL
        WHEN MATCHED THEN UPDATE SET nom_fuente_superficial = ISNULL(s.nom, t.nom_fuente_superficial)
        WHEN NOT MATCHED THEN INSERT (cod_fuente_superficial, nom_fuente_superficial) VALUES (s.COD_FUENTE_SUPERFICIAL, s.nom);

        -- Una entrega sin nombre de junta (la 11-09) nunca borra uno conocido
        MERGE dw.Junta AS t
        USING (SELECT ID_JUNTA, MAX(NULLIF(LTRIM(RTRIM(NOMBRE_JUNTA_VIGILANCIA)), N'')) AS nom FROM #obra WHERE ID_JUNTA IS NOT NULL GROUP BY ID_JUNTA) AS s
        ON t.id_junta = s.ID_JUNTA
        WHEN MATCHED AND s.nom IS NOT NULL THEN UPDATE SET nombre = s.nom
        WHEN NOT MATCHED THEN INSERT (id_junta, nombre) VALUES (s.ID_JUNTA, s.nom);

        /* Obra. Solo se actualiza si los atributos que trae son de una medición
           igual o más reciente que los vigentes: cargar una entrega vieja
           después de una nueva no los pisa. Si cambia la coordenada, la
           georreferenciación vuelve a "no evaluada". */
        MERGE dw.Obra AS t
        USING (
            SELECT ID_OBRA_CAPTACION AS id_obra, ID_MED_OBR, LTRIM(RTRIM(CODIGO)) AS codigo,
                   NOMBRE_OBRA, TIPO_OBRA, NATURALEZA,
                   CAST(ROUND(UTM_NORTE, 0) AS bigint) AS utm_norte, CAST(ROUND(UTM_ESTE, 0) AS bigint) AS utm_este, HUSO,
                   REGION, PROVINCIA, COMUNA, COD_CUENCA, COD_SUBCUENCA, COD_SUBSUBCUENCA, COD_SECTOR_SHA,
                   COD_FUENTE_SUPERFICIAL, NOMBRE_FUENTE, ID_JUNTA, PARTE_JUNTA, REPRESENTA_JUNTA,
                   EXTRAE_CANAL, NOMBRE_CANAL, APR, PUNTOALT, TIENE_MOTOBOMBA, TIENE_BOCATOMA, TIPO_BOCATOMA,
                   DESCARGA_CAUCE_NATURAL, HABILITADA, MOTIVO_DESHABILITADA, MOTIVO_OTRA, ESTADO_OBRA,
                   MOTIVO_CAMBIO_ESTADO, CAST(etl.fn_us_a_datetime2(FECHA_CAMBIO_ESTADO) AS datetime2(0)) AS FECHA_CAMBIO_ESTADO,
                   MOTIVO_CAMBIO_INFORMANTE, fecha_atributos
            FROM #obra
        ) AS s
        ON t.id_obra = s.id_obra
        WHEN MATCHED AND s.fecha_atributos >= t.fecha_atributos THEN UPDATE SET
            id_med_obr = s.ID_MED_OBR, codigo = s.codigo, nombre_obra = s.NOMBRE_OBRA, tipo_obra = s.TIPO_OBRA,
            naturaleza = s.NATURALEZA,
            huso_resuelto     = CASE WHEN t.utm_norte = s.utm_norte AND t.utm_este = s.utm_este THEN t.huso_resuelto END,
            lat               = CASE WHEN t.utm_norte = s.utm_norte AND t.utm_este = s.utm_este THEN t.lat END,
            lon               = CASE WHEN t.utm_norte = s.utm_norte AND t.utm_este = s.utm_este THEN t.lon END,
            coordenada_valida = CASE WHEN t.utm_norte = s.utm_norte AND t.utm_este = s.utm_este THEN t.coordenada_valida END,
            utm_norte = s.utm_norte, utm_este = s.utm_este, huso_origen = s.HUSO,
            cod_region = s.REGION, cod_provincia = s.PROVINCIA, cod_comuna = s.COMUNA,
            cod_cuenca = s.COD_CUENCA, cod_subcuenca = s.COD_SUBCUENCA, cod_subsubcuenca = s.COD_SUBSUBCUENCA,
            cod_sector_sha = s.COD_SECTOR_SHA, cod_fuente_superficial = s.COD_FUENTE_SUPERFICIAL,
            nombre_fuente = s.NOMBRE_FUENTE, id_junta = s.ID_JUNTA, parte_junta = s.PARTE_JUNTA,
            representa_junta = s.REPRESENTA_JUNTA, extrae_canal = s.EXTRAE_CANAL, nombre_canal = s.NOMBRE_CANAL,
            apr = s.APR, puntoalt = s.PUNTOALT, tiene_motobomba = s.TIENE_MOTOBOMBA, tiene_bocatoma = s.TIENE_BOCATOMA,
            tipo_bocatoma = s.TIPO_BOCATOMA, descarga_cauce_natural = s.DESCARGA_CAUCE_NATURAL,
            habilitada = s.HABILITADA, motivo_deshabilitada = s.MOTIVO_DESHABILITADA, motivo_otra = s.MOTIVO_OTRA,
            estado_obra = s.ESTADO_OBRA, motivo_cambio_estado = s.MOTIVO_CAMBIO_ESTADO,
            fecha_cambio_estado = s.FECHA_CAMBIO_ESTADO, motivo_cambio_informante = s.MOTIVO_CAMBIO_INFORMANTE,
            fecha_atributos = s.fecha_atributos, id_carga_atributos = @id_carga
        WHEN NOT MATCHED THEN INSERT (
            id_obra, id_med_obr, codigo, nombre_obra, tipo_obra, naturaleza, utm_norte, utm_este, huso_origen,
            cod_region, cod_provincia, cod_comuna, cod_cuenca, cod_subcuenca, cod_subsubcuenca, cod_sector_sha,
            cod_fuente_superficial, nombre_fuente, id_junta, parte_junta, representa_junta, extrae_canal,
            nombre_canal, apr, puntoalt, tiene_motobomba, tiene_bocatoma, tipo_bocatoma, descarga_cauce_natural,
            habilitada, motivo_deshabilitada, motivo_otra, estado_obra, motivo_cambio_estado, fecha_cambio_estado,
            motivo_cambio_informante, fecha_atributos, id_carga_atributos, id_carga_alta)
        VALUES (
            s.id_obra, s.ID_MED_OBR, s.codigo, s.NOMBRE_OBRA, s.TIPO_OBRA, s.NATURALEZA, s.utm_norte, s.utm_este, s.HUSO,
            s.REGION, s.PROVINCIA, s.COMUNA, s.COD_CUENCA, s.COD_SUBCUENCA, s.COD_SUBSUBCUENCA, s.COD_SECTOR_SHA,
            s.COD_FUENTE_SUPERFICIAL, s.NOMBRE_FUENTE, s.ID_JUNTA, s.PARTE_JUNTA, s.REPRESENTA_JUNTA, s.EXTRAE_CANAL,
            s.NOMBRE_CANAL, s.APR, s.PUNTOALT, s.TIENE_MOTOBOMBA, s.TIENE_BOCATOMA, s.TIPO_BOCATOMA, s.DESCARGA_CAUCE_NATURAL,
            s.HABILITADA, s.MOTIVO_DESHABILITADA, s.MOTIVO_OTRA, s.ESTADO_OBRA, s.MOTIVO_CAMBIO_ESTADO, s.FECHA_CAMBIO_ESTADO,
            s.MOTIVO_CAMBIO_INFORMANTE, s.fecha_atributos, @id_carga, @id_carga);

        MERGE dw.Obra_Derecho_Extracto AS t
        USING (SELECT ID_OBRA_CAPTACION AS id_obra, TIPO_DERECHO, VOLUMEN_ANUAL, CAUDAL_ENERO, CAUDAL_FEBRERO, CAUDAL_MARZO,
                      CAUDAL_ABRIL, CAUDAL_MAYO, CAUDAL_JUNIO, CAUDAL_JULIO, CAUDAL_AGOSTO, CAUDAL_SEPTIEMBRE,
                      CAUDAL_OCTUBRE, CAUDAL_NOVIEMBRE, CAUDAL_DICIEMBRE, fecha_atributos FROM #obra) AS s
        ON t.id_obra = s.id_obra
        WHEN MATCHED AND s.fecha_atributos >= t.fecha_atributos THEN UPDATE SET
            tipo_derecho = s.TIPO_DERECHO, volumen_anual = s.VOLUMEN_ANUAL, caudal_enero = s.CAUDAL_ENERO,
            caudal_febrero = s.CAUDAL_FEBRERO, caudal_marzo = s.CAUDAL_MARZO, caudal_abril = s.CAUDAL_ABRIL,
            caudal_mayo = s.CAUDAL_MAYO, caudal_junio = s.CAUDAL_JUNIO, caudal_julio = s.CAUDAL_JULIO,
            caudal_agosto = s.CAUDAL_AGOSTO, caudal_septiembre = s.CAUDAL_SEPTIEMBRE, caudal_octubre = s.CAUDAL_OCTUBRE,
            caudal_noviembre = s.CAUDAL_NOVIEMBRE, caudal_diciembre = s.CAUDAL_DICIEMBRE, fecha_atributos = s.fecha_atributos
        WHEN NOT MATCHED THEN INSERT (id_obra, tipo_derecho, volumen_anual, caudal_enero, caudal_febrero, caudal_marzo,
            caudal_abril, caudal_mayo, caudal_junio, caudal_julio, caudal_agosto, caudal_septiembre, caudal_octubre,
            caudal_noviembre, caudal_diciembre, fecha_atributos)
        VALUES (s.id_obra, s.TIPO_DERECHO, s.VOLUMEN_ANUAL, s.CAUDAL_ENERO, s.CAUDAL_FEBRERO, s.CAUDAL_MARZO,
            s.CAUDAL_ABRIL, s.CAUDAL_MAYO, s.CAUDAL_JUNIO, s.CAUDAL_JULIO, s.CAUDAL_AGOSTO, s.CAUDAL_SEPTIEMBRE,
            s.CAUDAL_OCTUBRE, s.CAUDAL_NOVIEMBRE, s.CAUDAL_DICIEMBRE, s.fecha_atributos);

        INSERT dw.Obra_Canal (id_obra, canal_transmision)
        SELECT DISTINCT m.id_obra, m.canal_transmision
        FROM #m m
        WHERE m.canal_transmision IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM dw.Obra_Canal c WHERE c.id_obra = m.id_obra AND c.canal_transmision = m.canal_transmision);

        COMMIT;

        /* Titulares e informantes: atributos de su fila válida más reciente. */
        DROP TABLE IF EXISTS #tit;
        SELECT etl.fn_rut_normalizado(s.RUT_USU) AS rut, s.RUT_USU, s.TIP_USU, s.NOMB_USU, s.A_PAT_USU, s.A_MAT_USU,
               s.GEN_USU, s.REG_USU, s.PRO_USU, s.COM_USU, s.DIR_USU, s.TEL_FIJ_USU, s.TEL_MOV_USU, s.EMAIL_USU,
               m.fecha_medicion,
               ROW_NUMBER() OVER (PARTITION BY etl.fn_rut_normalizado(s.RUT_USU) ORDER BY m.fecha_medicion DESC, m.id_fila DESC) AS rn
        INTO #tit
        FROM #m m JOIN stg.Medicion_Carga s ON s.id_fila = m.id_fila
        WHERE etl.fn_rut_normalizado(s.RUT_USU) IS NOT NULL;

        DROP TABLE IF EXISTS #obra_tit;
        SELECT m.id_obra, etl.fn_rut_normalizado(s.RUT_USU) AS rut,
               MAX(etl.fn_rut_normalizado(s.RUT_EMPRESA)) AS rut_empresa,
               MIN(m.fecha_medicion) AS primera, MAX(m.fecha_medicion) AS ultima
        INTO #obra_tit
        FROM #m m JOIN stg.Medicion_Carga s ON s.id_fila = m.id_fila
        WHERE etl.fn_rut_normalizado(s.RUT_USU) IS NOT NULL
        GROUP BY m.id_obra, etl.fn_rut_normalizado(s.RUT_USU);

        DROP TABLE IF EXISTS #inf;
        SELECT s.ID_INFORMANTE, etl.fn_rut_normalizado(s.RUT_INF) AS rut, s.TIP_INF, s.NOMB_INF, s.A_PAT_INF, s.A_MAT_INF,
               s.NACIONALIDAD, s.GEN_INF, s.REG_INF, s.PROV_INF, s.COM_INF, s.DIR_INF, s.TEL_FIJ_INF, s.TEL_MOV_INF,
               s.EMAIL_INF, m.fecha_medicion,
               ROW_NUMBER() OVER (PARTITION BY s.ID_INFORMANTE ORDER BY m.fecha_medicion DESC, m.id_fila DESC) AS rn
        INTO #inf
        FROM #m m JOIN stg.Medicion_Carga s ON s.id_fila = m.id_fila
        WHERE s.ID_INFORMANTE IS NOT NULL;

        BEGIN TRANSACTION;

        MERGE dw.Titular AS t
        USING (SELECT * FROM #tit WHERE rn = 1) AS s
        ON t.rut = s.rut
        WHEN MATCHED AND s.fecha_medicion >= t.fecha_atributos THEN UPDATE SET
            rut_origen = s.RUT_USU, tipo_usuario = s.TIP_USU, nombres = s.NOMB_USU, apellido_paterno = s.A_PAT_USU,
            apellido_materno = s.A_MAT_USU, genero = s.GEN_USU, cod_region = s.REG_USU, cod_provincia = s.PRO_USU,
            cod_comuna = s.COM_USU, direccion = s.DIR_USU, telefono_fijo = s.TEL_FIJ_USU, telefono_movil = s.TEL_MOV_USU,
            email = s.EMAIL_USU, fecha_atributos = s.fecha_medicion
        WHEN NOT MATCHED THEN INSERT (rut, rut_origen, tipo_usuario, nombres, apellido_paterno, apellido_materno, genero,
            cod_region, cod_provincia, cod_comuna, direccion, telefono_fijo, telefono_movil, email, fecha_atributos)
        VALUES (s.rut, s.RUT_USU, s.TIP_USU, s.NOMB_USU, s.A_PAT_USU, s.A_MAT_USU, s.GEN_USU, s.REG_USU, s.PRO_USU,
            s.COM_USU, s.DIR_USU, s.TEL_FIJ_USU, s.TEL_MOV_USU, s.EMAIL_USU, s.fecha_medicion);

        MERGE dw.Obra_Titular AS t
        USING #obra_tit AS s
        ON t.id_obra = s.id_obra AND t.rut = s.rut
        WHEN MATCHED THEN UPDATE SET
            primera_medicion = CASE WHEN s.primera < t.primera_medicion THEN s.primera ELSE t.primera_medicion END,
            ultima_medicion  = CASE WHEN s.ultima  > t.ultima_medicion  THEN s.ultima  ELSE t.ultima_medicion  END,
            rut_empresa      = CASE WHEN s.ultima >= t.ultima_medicion THEN ISNULL(s.rut_empresa, t.rut_empresa) ELSE t.rut_empresa END
        WHEN NOT MATCHED THEN INSERT (id_obra, rut, rut_empresa, primera_medicion, ultima_medicion)
        VALUES (s.id_obra, s.rut, s.rut_empresa, s.primera, s.ultima);

        MERGE dw.Informante_Persona AS t
        USING (SELECT * FROM #inf WHERE rn = 1) AS s
        ON t.id_informante = s.ID_INFORMANTE
        WHEN MATCHED AND s.fecha_medicion >= t.fecha_atributos THEN UPDATE SET
            rut = s.rut, tipo_informante = s.TIP_INF, nombres = s.NOMB_INF, apellido_paterno = s.A_PAT_INF,
            apellido_materno = s.A_MAT_INF, nacionalidad = s.NACIONALIDAD, genero = s.GEN_INF, cod_region = s.REG_INF,
            cod_provincia = s.PROV_INF, cod_comuna = s.COM_INF, direccion = s.DIR_INF, telefono_fijo = s.TEL_FIJ_INF,
            telefono_movil = s.TEL_MOV_INF, email = s.EMAIL_INF, fecha_atributos = s.fecha_medicion
        WHEN NOT MATCHED THEN INSERT (id_informante, rut, tipo_informante, nombres, apellido_paterno, apellido_materno,
            nacionalidad, genero, cod_region, cod_provincia, cod_comuna, direccion, telefono_fijo, telefono_movil,
            email, fecha_atributos)
        VALUES (s.ID_INFORMANTE, s.rut, s.TIP_INF, s.NOMB_INF, s.A_PAT_INF, s.A_MAT_INF, s.NACIONALIDAD, s.GEN_INF,
            s.REG_INF, s.PROV_INF, s.COM_INF, s.DIR_INF, s.TEL_FIJ_INF, s.TEL_MOV_INF, s.EMAIL_INF, s.fecha_medicion);

        COMMIT;
        DROP TABLE IF EXISTS #obra, #tit, #obra_tit, #inf;

        /* ---------- 3. Hecho ---------- */
        -- Colapso dentro del archivo: una fila por (obra, instante)
        DROP TABLE IF EXISTS #f;
        SELECT id_obra, fecha_medicion, CAST(fecha_medicion AS date) AS fecha_dia, fecha_origen, canal_transmision,
               tipo_medicion, caudal, altura_limnimetrica, nivel_freatico, totalizador, id_informante
        INTO #f
        FROM (
            SELECT *, ROW_NUMBER() OVER (PARTITION BY id_obra, fecha_medicion
                                         ORDER BY CASE WHEN fecha_origen IS NULL THEN 1 ELSE 0 END, fecha_origen DESC, id_fila DESC) AS rn
            FROM #m
        ) x
        WHERE rn = 1;
        DECLARE @validas bigint = (SELECT COUNT_BIG(*) FROM #m);
        DECLARE @unicas  bigint = (SELECT COUNT_BIG(*) FROM #f);
        DROP TABLE #m;
        CREATE CLUSTERED INDEX CX_f ON #f (id_obra, fecha_dia, fecha_medicion);

        -- OUTPUT de cada lote; se cuenta y se vacía en cada vuelta para no
        -- acumular una fila por medición (hasta 13 M) en tempdb.
        DECLARE @acciones TABLE (accion nvarchar(10));
        DECLARE @insertadas bigint = 0, @actualizadas bigint = 0;
        DECLARE @obras TABLE (n int IDENTITY PRIMARY KEY, id_obra int);
        INSERT @obras (id_obra) SELECT DISTINCT id_obra FROM #f ORDER BY id_obra;
        DECLARE @n int = 1, @total int = (SELECT COUNT(*) FROM @obras), @desde int, @hasta int;

        WHILE @n <= @total
        BEGIN
            SELECT @desde = MIN(id_obra), @hasta = MAX(id_obra)
            FROM @obras WHERE n BETWEEN @n AND @n + @obras_por_lote - 1;

            BEGIN TRANSACTION;
            MERGE dw.Medicion WITH (HOLDLOCK) AS t
            USING (SELECT * FROM #f WHERE id_obra BETWEEN @desde AND @hasta) AS s
            ON t.id_obra = s.id_obra AND t.fecha_dia = s.fecha_dia AND t.fecha_medicion = s.fecha_medicion
            WHEN MATCHED AND (
                   ISNULL(s.fecha_origen, '0001-01-01') > ISNULL(t.fecha_origen, '0001-01-01')
                OR (ISNULL(s.fecha_origen, '0001-01-01') = ISNULL(t.fecha_origen, '0001-01-01') AND @fecha_entrega > t.fecha_entrega)
            ) THEN UPDATE SET
                fecha_origen = s.fecha_origen, canal_transmision = s.canal_transmision, tipo_medicion = s.tipo_medicion,
                caudal = s.caudal, altura_limnimetrica = s.altura_limnimetrica, nivel_freatico = s.nivel_freatico,
                totalizador = s.totalizador, id_informante = s.id_informante,
                fecha_entrega = @fecha_entrega, id_carga = @id_carga
            WHEN NOT MATCHED THEN INSERT (id_obra, fecha_medicion, fecha_origen, canal_transmision, tipo_medicion, caudal,
                altura_limnimetrica, nivel_freatico, totalizador, id_informante, fecha_entrega, id_carga)
            VALUES (s.id_obra, s.fecha_medicion, s.fecha_origen, s.canal_transmision, s.tipo_medicion, s.caudal,
                s.altura_limnimetrica, s.nivel_freatico, s.totalizador, s.id_informante, @fecha_entrega, @id_carga)
            OUTPUT $action INTO @acciones (accion);
            COMMIT;

            SELECT @insertadas   += SUM(CASE WHEN accion = N'INSERT' THEN 1 ELSE 0 END),
                   @actualizadas += SUM(CASE WHEN accion = N'UPDATE' THEN 1 ELSE 0 END)
            FROM @acciones
            HAVING COUNT(*) > 0;
            DELETE @acciones;

            SET @n += @obras_por_lote;
        END;

        DECLARE @descartadas bigint = @unicas - @insertadas - @actualizadas;   -- perdieron contra lo ya cargado

        UPDATE etl.Carga_Archivo SET
            estado = 'OK', fin = SYSUTCDATETIME(),
            filas_leidas = @leidas, filas_rechazadas = @rechazadas, filas_colapsadas = @validas - @unicas,
            filas_insertadas = @insertadas, filas_actualizadas = @actualizadas, filas_descartadas = @descartadas,
            metricas_anuladas = @anuladas
        WHERE id_carga_archivo = @id_carga_archivo;

        -- stg ya no hace falta (los rechazos están en dq): se vacía para no
        -- dejar ~16 GB ocupados hasta la próxima carga. Si el archivo falla,
        -- stg se conserva para revisar (v4).
        TRUNCATE TABLE stg.Medicion_Carga;

        SELECT @leidas AS leidas, @rechazadas AS rechazadas, @validas - @unicas AS colapsadas,
               @insertadas AS insertadas, @actualizadas AS actualizadas, @descartadas AS descartadas, @anuladas AS metricas_anuladas;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK;
        UPDATE etl.Carga_Archivo SET estado = 'FALLIDA', fin = SYSUTCDATETIME(), detalle = ERROR_MESSAGE()
        WHERE id_carga_archivo = @id_carga_archivo;
        THROW;
    END CATCH;
END;
GO

/* ===========================================================================
   Derechos: stg.Derecho_Carga -> dw.Derecho (foto completa, reemplaza)
   =========================================================================== */
CREATE OR ALTER PROCEDURE etl.usp_cargar_derechos
    @id_carga_archivo int
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @id_carga int = (SELECT id_carga FROM etl.Carga_Archivo WHERE id_carga_archivo = @id_carga_archivo);
    IF @id_carga IS NULL THROW 50030, N'id_carga_archivo inexistente', 1;

    BEGIN TRY
        DECLARE @leidas bigint = (SELECT COUNT_BIG(*) FROM stg.Derecho_Carga);
        IF @leidas = 0 THROW 50031, N'stg.Derecho_Carga está vacía: no se reemplaza el catálogo por nada', 1;

        BEGIN TRANSACTION;
        DELETE dw.Derecho;
        INSERT dw.Derecho (codigo_obra, id_obra, codigo_expediente, n_solicitud, ejercicio, unidad_origen, factor_ls,
            q_enero, q_febrero, q_marzo, q_abril, q_mayo, q_junio, q_julio, q_agosto, q_septiembre, q_octubre,
            q_noviembre, q_diciembre, caudal_anual_promedio, id_carga)
        SELECT LTRIM(RTRIM(s.CODIGO_OBRA)), o.id_obra, LTRIM(RTRIM(s.CODIGO_EXP_DERECHO)), s.N_SOLICITUD,
               LTRIM(RTRIM(s.EJERCICIO_DEL_DERECHO)), ISNULL(LTRIM(RTRIM(s.UNIDAD_DE_CAUDAL)), N''), u.factor_ls,
               s.Q_ENERO, s.Q_FEBRERO, s.Q_MARZO, s.Q_ABRIL, s.Q_MAYO, s.Q_JUNIO, s.Q_JULIO, s.Q_AGOSTO,
               s.Q_SEPTIEMBRE, s.Q_OCTUBRE, s.Q_NOVIEMBRE, s.Q_DICIEMBRE, s.CAUDAL_ANUAL_PROMEDIO, @id_carga
        FROM stg.Derecho_Carga s
        LEFT JOIN dw.Obra o           ON o.codigo = LTRIM(RTRIM(s.CODIGO_OBRA))
        LEFT JOIN etl.Unidad_Caudal u ON u.unidad = ISNULL(LTRIM(RTRIM(s.UNIDAD_DE_CAUDAL)), N'')
        WHERE NULLIF(LTRIM(RTRIM(s.CODIGO_OBRA)), N'') IS NOT NULL;
        DECLARE @insertadas bigint = @@ROWCOUNT;
        COMMIT;

        -- Unidades que no están en etl.Unidad_Caudal: entran con factor NULL (fuera de las sumas) y se avisan
        DECLARE @desconocidas nvarchar(max) = (
            SELECT STRING_AGG(unidad_origen, N', ') FROM (
                SELECT DISTINCT d.unidad_origen FROM dw.Derecho d
                WHERE NOT EXISTS (SELECT 1 FROM etl.Unidad_Caudal u WHERE u.unidad = d.unidad_origen)) x);

        UPDATE etl.Carga_Archivo SET
            estado = 'OK', fin = SYSUTCDATETIME(), filas_leidas = @leidas, filas_insertadas = @insertadas,
            filas_rechazadas = @leidas - @insertadas, filas_colapsadas = 0, filas_actualizadas = 0, filas_descartadas = 0,
            detalle = CASE WHEN @desconocidas IS NOT NULL THEN CONCAT(N'Unidades sin factor: ', @desconocidas) END
        WHERE id_carga_archivo = @id_carga_archivo;

        SELECT @leidas AS leidas, @insertadas AS insertadas, @desconocidas AS unidades_sin_factor;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK;
        UPDATE etl.Carga_Archivo SET estado = 'FALLIDA', fin = SYSUTCDATETIME(), detalle = ERROR_MESSAGE()
        WHERE id_carga_archivo = @id_carga_archivo;
        THROW;
    END CATCH;
END;
GO

/* ===========================================================================
   Cierre: reconciliación, refresco de api y estado final de la corrida
   =========================================================================== */
CREATE OR ALTER PROCEDURE etl.usp_cerrar_carga
    @id_carga int
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @problemas nvarchar(max);

    -- Derechos de obras que entraron después que el catálogo
    UPDATE d SET id_obra = o.id_obra
    FROM dw.Derecho d JOIN dw.Obra o ON o.codigo = d.codigo_obra
    WHERE d.id_obra IS NULL;

    -- Reconciliación por archivo: toda fila leída tiene un destino
    SELECT @problemas = STRING_AGG(CAST(CONCAT(ruta, N': ', estado,
            CASE WHEN estado = 'OK' AND tipo = 'MEDICIONES'
                  AND filas_leidas <> filas_rechazadas + filas_colapsadas + filas_insertadas + filas_actualizadas + filas_descartadas
                 THEN N' (conteos no cuadran)' END) AS nvarchar(max)), N'; ')
    FROM etl.Carga_Archivo
    WHERE id_carga = @id_carga
      AND (estado <> 'OK'
           OR (tipo = 'MEDICIONES'
               AND filas_leidas <> filas_rechazadas + filas_colapsadas + filas_insertadas + filas_actualizadas + filas_descartadas));

    IF @problemas IS NOT NULL
    BEGIN
        UPDATE etl.Carga SET estado = 'FALLIDA', fin = SYSUTCDATETIME(), detalle = @problemas WHERE id_carga = @id_carga;
        DECLARE @msg nvarchar(2000) = CONCAT(N'Carga ', @id_carga, N' fallida: ', LEFT(@problemas, 1800));
        THROW 50040, @msg, 1;
    END;

    -- Refresco de la capa api (06_api.sql), solo si la corrida procesó algo:
    -- el trigger diario corre aunque no haya llegado nada. Mientras 06 no
    -- exista, se omite.
    IF OBJECT_ID('etl.usp_refrescar_api') IS NOT NULL
       AND EXISTS (SELECT 1 FROM etl.Carga_Archivo WHERE id_carga = @id_carga AND estado = 'OK')
        EXEC etl.usp_refrescar_api @id_carga = @id_carga;

    UPDATE etl.Carga SET estado = 'OK', fin = SYSUTCDATETIME() WHERE id_carga = @id_carga;
    SELECT id_carga, estado, inicio, fin FROM etl.Carga WHERE id_carga = @id_carga;
END;
GO

IF NOT EXISTS (SELECT 1 FROM etl.Version_Esquema WHERE version = 2)
    INSERT etl.Version_Esquema (version, descripcion)
    VALUES (2, N'Procedimientos de carga (sql/modelo/05)');
GO

-- v3: fechas de stg como bigint (µs) + etl.fn_us_a_datetime2. Requiere 05c antes.
IF NOT EXISTS (SELECT 1 FROM etl.Version_Esquema WHERE version = 3)
   AND (SELECT system_type_id FROM sys.columns WHERE object_id = OBJECT_ID('stg.Medicion_Carga') AND name = 'FECHA_MEDICION') = TYPE_ID('bigint')
    INSERT etl.Version_Esquema (version, descripcion)
    VALUES (3, N'Fechas de stg en microsegundos desde 1970 (sql/modelo/05c + 05)');
GO

-- v4: payload de dq.Rechazo comprimido, fecha futura contra la entrega, stg
-- vacía al terminar cada archivo. Requiere 05d antes.
IF NOT EXISTS (SELECT 1 FROM etl.Version_Esquema WHERE version = 4)
   AND COL_LENGTH('dq.Rechazo', 'payload_gz') IS NOT NULL
   AND COLUMNPROPERTY(OBJECT_ID('dq.Rechazo'), 'payload', 'IsComputed') = 1
    INSERT etl.Version_Esquema (version, descripcion)
    VALUES (4, N'Rechazos comprimidos y fecha futura contra la entrega (sql/modelo/05d + 05)');
GO
