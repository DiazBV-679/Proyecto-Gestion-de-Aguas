/* ===========================================================================
   06 — Capa de lectura: esquema api
   ---------------------------------------------------------------------------
   El contrato de lectura de docs/DISENO-DESTINO.md §7: la API lee api, nunca
   dw. Seis tablas, cada una con el grano en el nombre:

     api.Obra             1 fila por obra                         (~8,9 mil)
     api.Obra_Dia         1 fila por (obra, día)                  (~5,7 M)
     api.Obra_Canal       1 fila por (obra, canal de transmisión) (~11 mil)
     api.Informante_Obra  1 fila por (informante, obra)           (~8,9 mil)
     api.Cuenca           1 fila por (subsubcuenca, región)       (~400)
     api.Punto_Dia        1 fila por (punto, día)                 (~5,6 M)

   Un "punto" es lo que la API llama punto mientras llavee por coordenada:
   las obras que comparten coordenada y ubicación (§2.2). Se identifica con
   el menor id_obra del grupo. Punto_Dia existe solo para que las series por
   cuenca, subcuenca o SHAC no agrupen por coordenada en cada consulta (2,4 s
   contra 0,1 s en la cuenca 57, medido el 2026-11-05). Se elimina cuando la
   API pase a llavear por obra (riesgo R1).

   Las vistas con la forma de cada endpoint actual van en 07_compatibilidad.

   AGREGADOS ADITIVOS, NUNCA PROMEDIOS (§7.2): n, suma, min y max se suman o
   comparan entre obras, días o cualquier corte. Para la dispersión se guarda
   M2 = Σ(x − media)² por obra, no Σx²: nivel_freatico trae valores de hasta
   2e20 (medido el 2026-11-04, sin regla de rango todavía), cuyo cuadrado
   desborda decimal(38,6), y Σx² en float sufre cancelación. M2 se combina
   entre obras con la fórmula de Chan:
       M2_total = Σ M2_i + Σ n_i·media_i² − (Σ suma_i)² / Σ n_i
       desv     = SQRT(M2_total / (Σ n_i − 1))

   REFRESCO SIN PANTALLA VACÍA: cada tabla tiene una gemela en etl
   (etl.api_<tabla>) con la misma definición. etl.usp_refrescar_api llena las
   gemelas y las intercambia con ALTER TABLE ... SWITCH en una sola
   transacción de milisegundos: mientras se reconstruye, la API sigue leyendo
   la versión anterior, y las cinco tablas cambian juntas.

   Por eso las definiciones se escriben una sola vez, como plantilla, y se
   crean dos veces: SWITCH exige columnas, índices y compresión idénticos.
   Para cambiar una tabla más adelante: migración numerada que cambie las dos.

   Refresco completo por ahora (~3–5 min sobre 100 M filas). El incremental
   por delta (§7.8) es el paso siguiente.
   =========================================================================== */

/* ---------- 1. Tablas (api y su gemela en etl) ---------- */
DECLARE @plantillas TABLE (orden int, nombre sysname, ddl nvarchar(max));

INSERT @plantillas VALUES
(1, N'Obra', N'
CREATE TABLE {T} (
    id_obra                     int            NOT NULL,
    codigo                      nvarchar(50)   NOT NULL,
    id_med_obr                  int            NULL,
    nombre_obra                 nvarchar(300)  NULL,
    tipo_obra                   int            NULL,
    naturaleza                  int            NULL,
    es_pozo_subterraneo         bit            NOT NULL,

    -- coordenada: UTM tal como la registra la DGA + lo resuelto (05e)
    utm_norte                   bigint         NULL,
    utm_este                    bigint         NULL,
    huso_resuelto               tinyint        NULL,
    lat                         decimal(9,6)   NULL,
    lon                         decimal(9,6)   NULL,
    coordenada_valida           bit            NULL,   -- NULL = sin evaluar

    -- ubicación, desplegada: filtrar no une con nada
    cod_region                  int            NULL,
    cod_provincia               int            NULL,
    cod_comuna                  int            NULL,
    cod_cuenca                  int            NULL,
    nom_cuenca                  nvarchar(200)  NULL,
    cod_subcuenca               int            NULL,
    nom_subcuenca               nvarchar(200)  NULL,
    cod_subsubcuenca            int            NULL,
    nom_subsubcuenca            nvarchar(200)  NULL,
    cod_sector_sha              int            NULL,
    sector_sha                  nvarchar(200)  NULL,
    cod_acuifero                int            NULL,
    nom_acuifero                nvarchar(200)  NULL,
    cod_fuente_superficial      int            NULL,
    nom_fuente_superficial      nvarchar(200)  NULL,
    nombre_fuente               nvarchar(200)  NULL,

    -- junta e infraestructura
    id_junta                    int            NULL,
    nombre_junta                nvarchar(200)  NULL,
    parte_junta                 bit            NULL,
    representa_junta            bit            NULL,
    apr                         bit            NULL,
    extrae_canal                bit            NULL,
    nombre_canal                nvarchar(200)  NULL,
    habilitada                  bit            NULL,
    estado_obra                 int            NULL,

    -- titular: N:M; aquí el principal y el conteo. El principal es el
    -- registrado primero (primera medición en que aparece), como pidió la DGA
    -- en la revisión de la observación 6.1 (sept. 2026). Antes era el de la
    -- medición más reciente. La lista completa: api.v_Obra_Titular.
    -- Lo leen /puntos/derechos y la descarga (NOMBRE_COMPLETO_USUARIO en 07).
    n_titulares                 int            NOT NULL,
    rut_titular_principal       nvarchar(20)   NULL,
    titular_principal           nvarchar(800)  NULL,

    -- derecho según el extracto que viene en cada medición
    tipo_derecho                int            NULL,
    volumen_anual               float          NULL,
    caudal_enero                float NULL, caudal_febrero  float NULL, caudal_marzo     float NULL,
    caudal_abril                float NULL, caudal_mayo     float NULL, caudal_junio     float NULL,
    caudal_julio                float NULL, caudal_agosto   float NULL, caudal_septiembre float NULL,
    caudal_octubre              float NULL, caudal_noviembre float NULL, caudal_diciembre float NULL,

    -- derechos según el catálogo de Derechos Concedidos (1:N), en L/s.
    -- Acciones y Regadores no son volumétricos: se cuentan, no se suman.
    n_derechos                  int            NOT NULL,
    n_derechos_no_volumetricos  int            NOT NULL,
    derecho_permanente_ls       float          NULL,
    derecho_eventual_ls         float          NULL,

    -- agregados aditivos de las mediciones (ver cabecera)
    n_mediciones                bigint         NOT NULL,
    caudal_n                    bigint         NOT NULL,
    caudal_suma                 float          NULL,
    caudal_m2                   float          NULL,
    caudal_min                  float          NULL,
    caudal_max                  float          NULL,
    altura_n                    bigint         NOT NULL,
    altura_suma                 float          NULL,
    altura_m2                   float          NULL,
    altura_min                  float          NULL,
    altura_max                  float          NULL,
    nivel_n                     bigint         NOT NULL,
    nivel_suma                  float          NULL,
    nivel_m2                    float          NULL,
    nivel_min                   float          NULL,
    nivel_max                   float          NULL,
    totalizador_max             float          NULL,

    -- por día: la media de medias diarias que hoy publica /puntos/estadisticas
    n_dias                      int            NOT NULL,
    caudal_n_dias               int            NOT NULL,
    caudal_suma_medias_diarias  float          NULL,

    primera_medicion            datetime2(3)   NULL,
    ultima_medicion             datetime2(3)   NULL,
    id_carga_refresco           int            NULL,
    CONSTRAINT PK_{N} PRIMARY KEY CLUSTERED (id_obra)
);
CREATE INDEX IX_{N}_Coord ON {T} (utm_norte, utm_este);   -- mientras la API llavee por coordenada
'),
(2, N'Obra_Dia', N'
CREATE TABLE {T} (
    id_obra          int    NOT NULL,
    fecha            date   NOT NULL,
    n_mediciones     int    NOT NULL,
    caudal_n         int    NOT NULL,
    caudal_suma      float  NULL,
    caudal_min       float  NULL,
    caudal_max       float  NULL,
    altura_n         int    NOT NULL,
    altura_suma      float  NULL,
    altura_min       float  NULL,
    altura_max       float  NULL,
    nivel_n          int    NOT NULL,
    nivel_suma       float  NULL,
    nivel_min        float  NULL,
    nivel_max        float  NULL,
    totalizador_max  float  NULL
);
-- Columnstore agrupado: las series por cuenca, subcuenca o SHAC agregan
-- cientos de miles de días-obra (la cuenca 57 son 942 mil) y en rowstore
-- eso era un scan en un hilo, 2,2 s de CPU (medido el 2026-11-04). En
-- columnstore corre en modo batch y paralelo, para cualquier corte, sin un
-- índice por cada uno. La serie por punto busca por la PK no agrupada.
CREATE CLUSTERED COLUMNSTORE INDEX CCI_{N} ON {T};
ALTER TABLE {T} ADD CONSTRAINT PK_{N} PRIMARY KEY NONCLUSTERED (id_obra, fecha);
'),
(3, N'Obra_Canal', N'
CREATE TABLE {T} (
    id_obra            int           NOT NULL,
    canal_transmision  tinyint       NULL,
    n_mediciones       bigint        NOT NULL,
    primera_medicion   datetime2(3)  NOT NULL,
    ultima_medicion    datetime2(3)  NOT NULL
);
CREATE CLUSTERED INDEX CX_{N} ON {T} (id_obra, canal_transmision);
'),
(4, N'Informante_Obra', N'
CREATE TABLE {T} (
    id_informante      int           NULL,
    id_obra            int           NOT NULL,
    n_mediciones       bigint        NOT NULL,
    primera_medicion   datetime2(3)  NOT NULL,
    ultima_medicion    datetime2(3)  NOT NULL
);
CREATE CLUSTERED INDEX CX_{N} ON {T} (id_obra, id_informante);
'),
(5, N'Cuenca', N'
CREATE TABLE {T} (
    cod_cuenca         int            NOT NULL,
    nom_cuenca         nvarchar(200)  NULL,
    cod_subcuenca      int            NULL,
    nom_subcuenca      nvarchar(200)  NULL,
    cod_subsubcuenca   int            NULL,
    nom_subsubcuenca   nvarchar(200)  NULL,
    cod_region         int            NULL,
    n_obras            int            NOT NULL
);
CREATE CLUSTERED INDEX CX_{N} ON {T} (cod_cuenca, cod_subcuenca, cod_subsubcuenca, cod_region);
'),
(6, N'Punto_Dia', N'
CREATE TABLE {T} (
    id_punto          int    NOT NULL,   -- menor id_obra del grupo de coordenada
    fecha             date   NOT NULL,
    -- copiados de api.Obra para que el filtro por nivel llegue al columnstore
    cod_cuenca        int    NULL,
    cod_subcuenca     int    NULL,
    cod_subsubcuenca  int    NULL,
    caudal_n          int    NOT NULL,
    caudal_suma       float  NULL,
    altura_n          int    NOT NULL,
    altura_suma       float  NULL,
    nivel_n           int    NOT NULL,
    nivel_suma        float  NULL,
    totalizador_max   float  NULL,
    -- v8: extremos reales del día (de las mediciones, vía Obra_Dia), no de la
    -- media diaria. Al final de la tabla porque 06d los agrega con ALTER en
    -- las bases existentes, y SWITCH exige el mismo orden en las dos gemelas.
    caudal_min        float  NULL,
    caudal_max        float  NULL
);
CREATE CLUSTERED COLUMNSTORE INDEX CCI_{N} ON {T};
ALTER TABLE {T} ADD CONSTRAINT PK_{N} PRIMARY KEY NONCLUSTERED (id_punto, fecha);
');

DECLARE @orden int = 0, @nombre sysname, @ddl nvarchar(max), @destino nvarchar(300), @sql nvarchar(max);
WHILE 1 = 1
BEGIN
    SELECT TOP 1 @orden = orden, @nombre = nombre, @ddl = ddl FROM @plantillas WHERE orden > @orden ORDER BY orden;
    IF @@ROWCOUNT = 0 BREAK;

    -- la tabla de la API
    IF OBJECT_ID(N'api.' + @nombre) IS NULL
    BEGIN
        SET @sql = REPLACE(REPLACE(@ddl, N'{T}', N'api.' + QUOTENAME(@nombre)), N'{N}', N'api_' + @nombre);
        EXEC (@sql);
    END;
    -- su gemela de construcción
    IF OBJECT_ID(N'etl.api_' + @nombre) IS NULL
    BEGIN
        SET @sql = REPLACE(REPLACE(@ddl, N'{T}', N'etl.' + QUOTENAME(N'api_' + @nombre)), N'{N}', N'etl_api_' + @nombre);
        EXEC (@sql);
    END;
END;
GO

/* ---------- 2. Bitácora de refrescos ---------- */
IF OBJECT_ID('etl.Refresco_Api') IS NULL
CREATE TABLE etl.Refresco_Api (
    id_refresco            int IDENTITY  NOT NULL CONSTRAINT PK_Refresco_Api PRIMARY KEY,
    id_carga               int           NULL,
    inicio                 datetime2(0)  NOT NULL CONSTRAINT DF_RefrescoApi_Inicio DEFAULT SYSUTCDATETIME(),
    fin                    datetime2(0)  NULL,
    estado                 varchar(20)   NOT NULL CONSTRAINT DF_RefrescoApi_Estado DEFAULT 'EN_CURSO',
    filas_obra             int           NULL,
    filas_obra_dia         bigint        NULL,
    filas_obra_canal       int           NULL,
    filas_informante_obra  int           NULL,
    filas_cuenca           int           NULL,
    detalle                nvarchar(max) NULL,
    CONSTRAINT CK_RefrescoApi_Estado CHECK (estado IN ('EN_CURSO', 'OK', 'FALLIDA'))
);
GO
IF COL_LENGTH('etl.Refresco_Api', 'filas_punto_dia') IS NULL
    ALTER TABLE etl.Refresco_Api ADD filas_punto_dia bigint NULL;
GO

/* ---------- 3. Titulares de una obra ----------
   Nombre y RUT, como la API actual. Los datos de contacto (dirección,
   teléfono, email) quedan en dw y NO se exponen aquí hasta que se responda
   docs/PREGUNTAS-OSCAR.md §5. */
CREATE OR ALTER VIEW api.v_Obra_Titular AS
SELECT ot.id_obra, ot.rut, t.nombre_completo, t.tipo_usuario, ot.rut_empresa,
       ot.primera_medicion, ot.ultima_medicion
FROM dw.Obra_Titular ot
JOIN dw.Titular t ON t.rut = ot.rut;
GO

/* ---------- 4. Refresco ----------
   EXECUTE AS OWNER: lo llama usp_cerrar_carga con la identidad de Synapse,
   que no tiene ALTER sobre api ni etl, y TRUNCATE/SWITCH lo exigen (el
   encadenamiento de propiedad cubre SELECT/INSERT, no esos dos). */
CREATE OR ALTER PROCEDURE etl.usp_refrescar_api
    @id_carga int = NULL
WITH EXECUTE AS OWNER
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    INSERT etl.Refresco_Api (id_carga) VALUES (@id_carga);
    DECLARE @id_refresco int = SCOPE_IDENTITY();

    BEGIN TRY
        -- Restos de un refresco cortado
        TRUNCATE TABLE etl.api_Obra;
        TRUNCATE TABLE etl.api_Obra_Dia;
        TRUNCATE TABLE etl.api_Obra_Canal;
        TRUNCATE TABLE etl.api_Informante_Obra;
        TRUNCATE TABLE etl.api_Cuenca;
        TRUNCATE TABLE etl.api_Punto_Dia;

        /* Obra_Dia primero: api.Obra toma de aquí los conteos por día */
        INSERT etl.api_Obra_Dia WITH (TABLOCK)
            (id_obra, fecha, n_mediciones,
             caudal_n, caudal_suma, caudal_min, caudal_max,
             altura_n, altura_suma, altura_min, altura_max,
             nivel_n,  nivel_suma,  nivel_min,  nivel_max,
             totalizador_max)
        SELECT id_obra, fecha_dia, COUNT(*),
               COUNT(caudal), SUM(caudal), MIN(caudal), MAX(caudal),
               COUNT(altura_limnimetrica), SUM(altura_limnimetrica), MIN(altura_limnimetrica), MAX(altura_limnimetrica),
               COUNT(nivel_freatico), SUM(nivel_freatico), MIN(nivel_freatico), MAX(nivel_freatico),
               MAX(totalizador)
        FROM dw.Medicion
        GROUP BY id_obra, fecha_dia;
        DECLARE @filas_dia bigint = @@ROWCOUNT;

        WITH agg AS (
            SELECT id_obra,
                   COUNT_BIG(*)                                                  AS n_mediciones,
                   COUNT_BIG(caudal)                                             AS caudal_n,
                   SUM(caudal)                                                   AS caudal_suma,
                   VARP(caudal) * COUNT_BIG(caudal)                              AS caudal_m2,
                   MIN(caudal) AS caudal_min, MAX(caudal) AS caudal_max,
                   COUNT_BIG(altura_limnimetrica)                                AS altura_n,
                   SUM(altura_limnimetrica)                                      AS altura_suma,
                   VARP(altura_limnimetrica) * COUNT_BIG(altura_limnimetrica)    AS altura_m2,
                   MIN(altura_limnimetrica) AS altura_min, MAX(altura_limnimetrica) AS altura_max,
                   COUNT_BIG(nivel_freatico)                                     AS nivel_n,
                   SUM(nivel_freatico)                                           AS nivel_suma,
                   VARP(nivel_freatico) * COUNT_BIG(nivel_freatico)              AS nivel_m2,
                   MIN(nivel_freatico) AS nivel_min, MAX(nivel_freatico) AS nivel_max,
                   MAX(totalizador)                                              AS totalizador_max,
                   MIN(fecha_medicion) AS primera_medicion, MAX(fecha_medicion) AS ultima_medicion
            FROM dw.Medicion
            GROUP BY id_obra
        ),
        dia AS (
            SELECT id_obra,
                   COUNT(*)                                          AS n_dias,
                   SUM(CASE WHEN caudal_n > 0 THEN 1 ELSE 0 END)     AS caudal_n_dias,
                   SUM(caudal_suma / NULLIF(caudal_n, 0))            AS caudal_suma_medias_diarias
            FROM etl.api_Obra_Dia
            GROUP BY id_obra
        ),
        tit AS (
            SELECT id_obra, COUNT(*) AS n_titulares, MAX(CASE WHEN rn = 1 THEN rut END) AS rut_principal
            FROM (SELECT id_obra, rut,
                         ROW_NUMBER() OVER (PARTITION BY id_obra ORDER BY primera_medicion, rut) AS rn
                  FROM dw.Obra_Titular) x
            GROUP BY id_obra
        ),
        der AS (
            SELECT id_obra,
                   COUNT(*)                                                                AS n_derechos,
                   SUM(CASE WHEN factor_ls IS NULL THEN 1 ELSE 0 END)                      AS n_no_volumetricos,
                   SUM(CASE WHEN es_permanente = 1 THEN caudal_anual_promedio_ls END)      AS permanente_ls,
                   SUM(CASE WHEN es_permanente = 0 THEN caudal_anual_promedio_ls END)      AS eventual_ls
            FROM dw.Derecho
            WHERE id_obra IS NOT NULL
            GROUP BY id_obra
        )
        INSERT etl.api_Obra WITH (TABLOCK)
        SELECT o.id_obra, o.codigo, o.id_med_obr, o.nombre_obra, o.tipo_obra, o.naturaleza,
               ISNULL(o.es_pozo_subterraneo, 0),
               o.utm_norte, o.utm_este, o.huso_resuelto, o.lat, o.lon, o.coordenada_valida,
               o.cod_region, o.cod_provincia, o.cod_comuna,
               o.cod_cuenca, cu.nom_cuenca, o.cod_subcuenca, sc.nom_subcuenca, o.cod_subsubcuenca, ssc.nom_subsubcuenca,
               o.cod_sector_sha, sh.sector_sha, sh.cod_acuifero, sh.nom_acuifero,
               o.cod_fuente_superficial, fs.nom_fuente_superficial, o.nombre_fuente,
               o.id_junta, j.nombre, o.parte_junta, o.representa_junta, o.apr,
               o.extrae_canal, o.nombre_canal, o.habilitada, o.estado_obra,
               ISNULL(tit.n_titulares, 0), tit.rut_principal, t.nombre_completo,
               ex.tipo_derecho, ex.volumen_anual,
               ex.caudal_enero, ex.caudal_febrero, ex.caudal_marzo, ex.caudal_abril, ex.caudal_mayo, ex.caudal_junio,
               ex.caudal_julio, ex.caudal_agosto, ex.caudal_septiembre, ex.caudal_octubre, ex.caudal_noviembre, ex.caudal_diciembre,
               ISNULL(der.n_derechos, 0), ISNULL(der.n_no_volumetricos, 0), der.permanente_ls, der.eventual_ls,
               ISNULL(agg.n_mediciones, 0),
               ISNULL(agg.caudal_n, 0), agg.caudal_suma, agg.caudal_m2, agg.caudal_min, agg.caudal_max,
               ISNULL(agg.altura_n, 0), agg.altura_suma, agg.altura_m2, agg.altura_min, agg.altura_max,
               ISNULL(agg.nivel_n, 0),  agg.nivel_suma,  agg.nivel_m2,  agg.nivel_min,  agg.nivel_max,
               agg.totalizador_max,
               ISNULL(dia.n_dias, 0), ISNULL(dia.caudal_n_dias, 0), dia.caudal_suma_medias_diarias,
               agg.primera_medicion, agg.ultima_medicion, @id_carga
        FROM dw.Obra o
        LEFT JOIN agg                       ON agg.id_obra = o.id_obra
        LEFT JOIN dia                       ON dia.id_obra = o.id_obra
        LEFT JOIN tit                       ON tit.id_obra = o.id_obra
        LEFT JOIN dw.Titular t              ON t.rut = tit.rut_principal
        LEFT JOIN der                       ON der.id_obra = o.id_obra
        LEFT JOIN dw.Obra_Derecho_Extracto ex ON ex.id_obra = o.id_obra
        LEFT JOIN dw.Cuenca cu              ON cu.cod_cuenca = o.cod_cuenca
        LEFT JOIN dw.Subcuenca sc           ON sc.cod_subcuenca = o.cod_subcuenca
        LEFT JOIN dw.Subsubcuenca ssc       ON ssc.cod_subsubcuenca = o.cod_subsubcuenca
        LEFT JOIN dw.Sector_Sha sh          ON sh.cod_sector_sha = o.cod_sector_sha
        LEFT JOIN dw.Fuente_Superficial fs  ON fs.cod_fuente_superficial = o.cod_fuente_superficial
        LEFT JOIN dw.Junta j                ON j.id_junta = o.id_junta;
        DECLARE @filas_obra int = @@ROWCOUNT;

        INSERT etl.api_Obra_Canal WITH (TABLOCK) (id_obra, canal_transmision, n_mediciones, primera_medicion, ultima_medicion)
        SELECT id_obra, canal_transmision, COUNT_BIG(*), MIN(fecha_medicion), MAX(fecha_medicion)
        FROM dw.Medicion
        GROUP BY id_obra, canal_transmision;
        DECLARE @filas_canal int = @@ROWCOUNT;

        INSERT etl.api_Informante_Obra WITH (TABLOCK) (id_informante, id_obra, n_mediciones, primera_medicion, ultima_medicion)
        SELECT id_informante, id_obra, COUNT_BIG(*), MIN(fecha_medicion), MAX(fecha_medicion)
        FROM dw.Medicion
        GROUP BY id_informante, id_obra;
        DECLARE @filas_informante int = @@ROWCOUNT;

        INSERT etl.api_Cuenca WITH (TABLOCK)
            (cod_cuenca, nom_cuenca, cod_subcuenca, nom_subcuenca, cod_subsubcuenca, nom_subsubcuenca, cod_region, n_obras)
        SELECT o.cod_cuenca, MAX(cu.nom_cuenca), o.cod_subcuenca, MAX(sc.nom_subcuenca),
               o.cod_subsubcuenca, MAX(ssc.nom_subsubcuenca), o.cod_region, COUNT(*)
        FROM dw.Obra o
        LEFT JOIN dw.Cuenca cu        ON cu.cod_cuenca = o.cod_cuenca
        LEFT JOIN dw.Subcuenca sc     ON sc.cod_subcuenca = o.cod_subcuenca
        LEFT JOIN dw.Subsubcuenca ssc ON ssc.cod_subsubcuenca = o.cod_subsubcuenca
        WHERE o.cod_cuenca IS NOT NULL
        GROUP BY o.cod_cuenca, o.cod_subcuenca, o.cod_subsubcuenca, o.cod_region;
        DECLARE @filas_cuenca int = @@ROWCOUNT;

        /* Punto_Dia: Obra_Dia agrupada por coordenada. La clave del grupo es
           la misma que agrupaba pipeline.sql (ubicación + coordenada), así
           que dos obras con la misma coordenada dan un solo punto y su media
           es SUM(suma)/SUM(n), exactamente el AVG de la tabla vieja. */
        WITH pt AS (
            SELECT id_obra, cod_cuenca, cod_subcuenca, cod_subsubcuenca,
                   MIN(id_obra) OVER (PARTITION BY cod_cuenca, nom_cuenca, cod_subcuenca, nom_subcuenca,
                                                   cod_subsubcuenca, nom_subsubcuenca, utm_norte, utm_este) AS id_punto
            FROM etl.api_Obra
        )
        INSERT etl.api_Punto_Dia WITH (TABLOCK)
            (id_punto, fecha, cod_cuenca, cod_subcuenca, cod_subsubcuenca,
             caudal_n, caudal_suma, altura_n, altura_suma, nivel_n, nivel_suma, totalizador_max,
             caudal_min, caudal_max)
        SELECT pt.id_punto, d.fecha, pt.cod_cuenca, pt.cod_subcuenca, pt.cod_subsubcuenca,
               SUM(d.caudal_n), SUM(d.caudal_suma), SUM(d.altura_n), SUM(d.altura_suma),
               SUM(d.nivel_n), SUM(d.nivel_suma), MAX(d.totalizador_max),
               MIN(d.caudal_min), MAX(d.caudal_max)
        FROM etl.api_Obra_Dia d
        JOIN pt ON pt.id_obra = d.id_obra
        GROUP BY pt.id_punto, d.fecha, pt.cod_cuenca, pt.cod_subcuenca, pt.cod_subsubcuenca;
        DECLARE @filas_punto_dia bigint = @@ROWCOUNT;

        /* Intercambio: las seis juntas, en milisegundos */
        BEGIN TRAN;
            TRUNCATE TABLE api.Obra;            ALTER TABLE etl.api_Obra            SWITCH TO api.Obra;
            TRUNCATE TABLE api.Obra_Dia;        ALTER TABLE etl.api_Obra_Dia        SWITCH TO api.Obra_Dia;
            TRUNCATE TABLE api.Obra_Canal;      ALTER TABLE etl.api_Obra_Canal      SWITCH TO api.Obra_Canal;
            TRUNCATE TABLE api.Informante_Obra; ALTER TABLE etl.api_Informante_Obra SWITCH TO api.Informante_Obra;
            TRUNCATE TABLE api.Cuenca;          ALTER TABLE etl.api_Cuenca          SWITCH TO api.Cuenca;
            TRUNCATE TABLE api.Punto_Dia;       ALTER TABLE etl.api_Punto_Dia       SWITCH TO api.Punto_Dia;
        COMMIT;

        UPDATE etl.Refresco_Api SET
            estado = 'OK', fin = SYSUTCDATETIME(),
            filas_obra = @filas_obra, filas_obra_dia = @filas_dia, filas_obra_canal = @filas_canal,
            filas_informante_obra = @filas_informante, filas_cuenca = @filas_cuenca,
            filas_punto_dia = @filas_punto_dia
        WHERE id_refresco = @id_refresco;

        SELECT id_refresco, estado, DATEDIFF(second, inicio, fin) AS segundos,
               filas_obra, filas_obra_dia, filas_obra_canal, filas_informante_obra, filas_cuenca, filas_punto_dia
        FROM etl.Refresco_Api WHERE id_refresco = @id_refresco;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK;
        UPDATE etl.Refresco_Api SET estado = 'FALLIDA', fin = SYSUTCDATETIME(), detalle = ERROR_MESSAGE()
        WHERE id_refresco = @id_refresco;
        THROW;
    END CATCH;
END;
GO

-- v5: capa api + refresco al cerrar cada carga
IF NOT EXISTS (SELECT 1 FROM etl.Version_Esquema WHERE version = 5)
   AND OBJECT_ID('etl.usp_refrescar_api') IS NOT NULL
    INSERT etl.Version_Esquema (version, descripcion)
    VALUES (5, N'Capa de lectura api y su refresco (sql/modelo/06)');
GO

-- v6: api.Obra_Dia en columnstore agrupado (en bases anteriores, migrar con 06b)
IF NOT EXISTS (SELECT 1 FROM etl.Version_Esquema WHERE version = 6)
   AND EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('api.Obra_Dia') AND type = 5)
   AND EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('etl.api_Obra_Dia') AND type = 5)
    INSERT etl.Version_Esquema (version, descripcion)
    VALUES (6, N'api.Obra_Dia en columnstore agrupado (sql/modelo/06b + 06)');
GO

-- v7: api.Punto_Dia, la serie por coordenada ya agrupada (aditivo: basta re-ejecutar 06)
IF NOT EXISTS (SELECT 1 FROM etl.Version_Esquema WHERE version = 7)
   AND EXISTS (SELECT 1 FROM etl.Version_Esquema WHERE version = 6)
   AND OBJECT_ID('api.Punto_Dia') IS NOT NULL
   AND OBJECT_ID('etl.api_Punto_Dia') IS NOT NULL
   AND COL_LENGTH('etl.Refresco_Api', 'filas_punto_dia') IS NOT NULL
    INSERT etl.Version_Esquema (version, descripcion)
    VALUES (7, N'api.Punto_Dia para las series por nivel (sql/modelo/06)');
GO

-- v8: caudal_min y caudal_max en api.Punto_Dia (en bases anteriores, migrar con 06d)
IF NOT EXISTS (SELECT 1 FROM etl.Version_Esquema WHERE version = 8)
   AND EXISTS (SELECT 1 FROM etl.Version_Esquema WHERE version = 7)
   AND COL_LENGTH('api.Punto_Dia', 'caudal_max') IS NOT NULL
   AND COL_LENGTH('etl.api_Punto_Dia', 'caudal_max') IS NOT NULL
    INSERT etl.Version_Esquema (version, descripcion)
    VALUES (8, N'Extremos reales del día en api.Punto_Dia (sql/modelo/06d + 06)');
GO

/* Primer llenado: no lo hace este script, para que se pueda revisar antes.
   Ejecutar aparte (~3–5 min):
       EXEC etl.usp_refrescar_api;
*/
