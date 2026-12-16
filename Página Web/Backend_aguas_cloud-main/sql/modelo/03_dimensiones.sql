/* ===========================================================================
   03 — Dimensiones del modelo
   ---------------------------------------------------------------------------
   Diferencias con DISENO-DESTINO.md §3.2, decididas el 2026-11-03:

   - Nombres: dw.Usuario y dw.Informante YA EXISTEN y la API los lee
     (dw_usuario.sql, pipeline.sql). El modelo nuevo usa dw.Titular,
     dw.Obra_Titular y dw.Informante_Persona; los nombres viejos quedan libres
     para las vistas de compatibilidad (07_compatibilidad.sql).
   - Datos personales EN CLARO: son información pública (decisión del
     2026-11-03). El RUT normalizado (sin puntos, DV en mayúscula) es la clave
     natural del titular. Qué publica la API se decide en las vistas de api.
   - Jerarquía de cuencas como catálogos, no como FK de dw.Obra: el 74 % de las
     filas no trae subsubcuenca, así que no puede ser la clave.
   - Huso: el HUSO del origen trae 1/2 y no es confiable. dw.Obra guarda el
     original y el resuelto (18/19), con lat/lon WGS84 y coordenada_valida,
     que escribe el script de georreferenciación.
   - dw.Derecho es 1:N con la obra (4.727 filas para 4.600 obras).
   - Los atributos de derecho que trae el extracto de mediciones (TIPO_DERECHO,
     CAUDAL_<MES>, VOLUMEN_ANUAL) van a dw.Obra_Derecho_Extracto: los lee la
     vista de compatibilidad para que la API no cambie de cifras en el corte.
     La fuente oficial pasa a ser dw.Derecho (observación 6.3).

   Atributos de obra "vigentes": los de la medición más reciente vista
   (fecha_atributos). Cargar una entrega vieja después de una nueva no los pisa.
   =========================================================================== */

/* Si dw.Obra existe con otra forma (optimizacion_modelo.sql §3.c la creaba con
   SELECT INTO), no seguir: un IF NOT EXISTS la dejaría tal cual en silencio. */
IF OBJECT_ID('dw.Obra') IS NOT NULL AND COL_LENGTH('dw.Obra', 'huso_resuelto') IS NULL
BEGIN
    RAISERROR('dw.Obra existe con otra estructura. Renombrarla a dw.Obra_previa antes de seguir.', 16, 1);
    SET NOEXEC ON;   -- no ejecuta nada más de este script en la sesión
END;
GO

/* ---------- catálogos geográficos e hidrográficos ---------- */

IF OBJECT_ID('dw.Cuenca') IS NULL
CREATE TABLE dw.Cuenca (
    cod_cuenca  int           NOT NULL CONSTRAINT PK_Cuenca PRIMARY KEY,
    nom_cuenca  nvarchar(200) NULL
);

IF OBJECT_ID('dw.Subcuenca') IS NULL
CREATE TABLE dw.Subcuenca (
    cod_subcuenca  int           NOT NULL CONSTRAINT PK_Subcuenca PRIMARY KEY,
    cod_cuenca     int           NULL,
    nom_subcuenca  nvarchar(200) NULL
);

IF OBJECT_ID('dw.Subsubcuenca') IS NULL
CREATE TABLE dw.Subsubcuenca (
    cod_subsubcuenca  int           NOT NULL CONSTRAINT PK_Subsubcuenca PRIMARY KEY,
    cod_subcuenca     int           NULL,
    nom_subsubcuenca  nvarchar(200) NULL
);

IF OBJECT_ID('dw.Sector_Sha') IS NULL
CREATE TABLE dw.Sector_Sha (
    cod_sector_sha  int           NOT NULL CONSTRAINT PK_Sector_Sha PRIMARY KEY,
    sector_sha      nvarchar(200) NULL,
    cod_acuifero    int           NULL,
    nom_acuifero    nvarchar(200) NULL
);

IF OBJECT_ID('dw.Fuente_Superficial') IS NULL
CREATE TABLE dw.Fuente_Superficial (
    cod_fuente_superficial  int           NOT NULL CONSTRAINT PK_Fuente_Superficial PRIMARY KEY,
    nom_fuente_superficial  nvarchar(200) NULL
);

-- El nombre llega desde la entrega 23-10 y solo para las regiones 6 a 12.
-- Una entrega sin nombre (la 11-09) nunca borra uno ya conocido.
IF OBJECT_ID('dw.Junta') IS NULL
CREATE TABLE dw.Junta (
    id_junta  int           NOT NULL CONSTRAINT PK_Junta PRIMARY KEY,
    nombre    nvarchar(200) NULL
);
GO

/* ---------- obra ---------- */

IF OBJECT_ID('dw.Obra') IS NULL
CREATE TABLE dw.Obra (
    id_obra                   int            NOT NULL CONSTRAINT PK_Obra PRIMARY KEY,   -- ID_OBRA_CAPTACION
    id_med_obr                int            NULL,                                      -- 1:1, identificador alternativo
    codigo                    nvarchar(50)   NOT NULL CONSTRAINT UQ_Obra_Codigo UNIQUE, -- clave natural DGA (OB-XXXX-N)
    nombre_obra               nvarchar(300)  NULL,
    tipo_obra                 int            NULL,
    naturaleza                int            NULL,
    es_pozo_subterraneo       AS CAST(CASE WHEN naturaleza = 1 THEN 1 ELSE 0 END AS bit) PERSISTED,

    -- coordenada (UTM WGS84) y su validación
    utm_norte                 bigint         NULL,
    utm_este                  bigint         NULL,
    huso_origen               int            NULL,      -- 1/2 tal como viene; no confiable
    huso_resuelto             tinyint        NULL,      -- 18/19, del script de georreferenciación
    lat                       decimal(9,6)   NULL,
    lon                       decimal(9,6)   NULL,
    coordenada_valida         bit            NULL,      -- NULL = todavía no evaluada

    -- ubicación administrativa e hidrográfica (códigos; nombres en catálogos)
    cod_region                int            NULL,
    cod_provincia             int            NULL,
    cod_comuna                int            NULL,
    cod_cuenca                int            NULL,
    cod_subcuenca             int            NULL,
    cod_subsubcuenca          int            NULL,
    cod_sector_sha            int            NULL,
    cod_fuente_superficial    int            NULL,
    nombre_fuente             nvarchar(200)  NULL,

    -- junta de vigilancia
    id_junta                  int            NULL,
    parte_junta               bit            NULL,
    representa_junta          bit            NULL,

    -- infraestructura y estado
    extrae_canal              bit            NULL,
    nombre_canal              nvarchar(200)  NULL,
    apr                       bit            NULL,
    puntoalt                  bit            NULL,
    tiene_motobomba           bit            NULL,
    tiene_bocatoma            bit            NULL,
    tipo_bocatoma             nvarchar(50)   NULL,
    descarga_cauce_natural    bit            NULL,
    habilitada                bit            NULL,
    motivo_deshabilitada      nvarchar(50)   NULL,
    motivo_otra               nvarchar(1000) NULL,
    estado_obra               int            NULL,
    motivo_cambio_estado      nvarchar(1000) NULL,
    fecha_cambio_estado       datetime2(0)   NULL,
    motivo_cambio_informante  nvarchar(1000) NULL,

    -- linaje de los atributos
    fecha_atributos           datetime2(3)   NOT NULL,  -- medición de la que salen los atributos vigentes
    id_carga_atributos        int            NOT NULL,
    id_carga_alta             int            NOT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Obra_Coord' AND object_id = OBJECT_ID('dw.Obra'))
    CREATE INDEX IX_Obra_Coord ON dw.Obra (utm_norte, utm_este);   -- compatibilidad: la API llavea por coordenada
GO

IF OBJECT_ID('dw.Obra_Derecho_Extracto') IS NULL
CREATE TABLE dw.Obra_Derecho_Extracto (
    id_obra            int    NOT NULL CONSTRAINT PK_Obra_Derecho_Extracto PRIMARY KEY
                              CONSTRAINT FK_ObraDerechoExtracto_Obra REFERENCES dw.Obra,
    tipo_derecho       int    NULL,
    volumen_anual      float  NULL,
    caudal_enero       float  NULL,
    caudal_febrero     float  NULL,
    caudal_marzo       float  NULL,
    caudal_abril       float  NULL,
    caudal_mayo        float  NULL,
    caudal_junio       float  NULL,
    caudal_julio       float  NULL,
    caudal_agosto      float  NULL,
    caudal_septiembre  float  NULL,
    caudal_octubre     float  NULL,
    caudal_noviembre   float  NULL,
    caudal_diciembre   float  NULL,
    fecha_atributos    datetime2(3) NOT NULL
);

-- Un canal por fila: la multiplicidad que hoy infla dw.Puntos_Mapa.
IF OBJECT_ID('dw.Obra_Canal') IS NULL
CREATE TABLE dw.Obra_Canal (
    id_obra            int      NOT NULL CONSTRAINT FK_ObraCanal_Obra REFERENCES dw.Obra,
    canal_transmision  smallint NOT NULL,
    CONSTRAINT PK_Obra_Canal PRIMARY KEY (id_obra, canal_transmision)
);
GO

/* ---------- personas ---------- */

IF OBJECT_ID('dw.Titular') IS NULL
CREATE TABLE dw.Titular (
    rut                nvarchar(20)  NOT NULL CONSTRAINT PK_Titular PRIMARY KEY,   -- normalizado
    rut_origen         nvarchar(30)  NULL,                                         -- tal como vino
    tipo_usuario       int           NULL,
    nombres            nvarchar(400) NULL,
    apellido_paterno   nvarchar(200) NULL,
    apellido_materno   nvarchar(200) NULL,
    nombre_completo    AS CAST(LTRIM(RTRIM(CONCAT(nombres, ' ', apellido_paterno, ' ', apellido_materno))) AS nvarchar(800)),
    genero             int           NULL,
    cod_region         int           NULL,
    cod_provincia      int           NULL,
    cod_comuna         int           NULL,
    direccion          nvarchar(400) NULL,
    telefono_fijo      nvarchar(50)  NULL,
    telefono_movil     nvarchar(50)  NULL,
    email              nvarchar(200) NULL,
    fecha_atributos    datetime2(3)  NOT NULL
);

-- N:M. Una obra puede tener muchos co-titulares: hasta 102 en la entrega 23-10.
IF OBJECT_ID('dw.Obra_Titular') IS NULL
CREATE TABLE dw.Obra_Titular (
    id_obra           int           NOT NULL CONSTRAINT FK_ObraTitular_Obra    REFERENCES dw.Obra,
    rut               nvarchar(20)  NOT NULL CONSTRAINT FK_ObraTitular_Titular REFERENCES dw.Titular,
    rut_empresa       nvarchar(20)  NULL,       -- RUT_EMPRESA del origen; semántica por confirmar
    primera_medicion  datetime2(3)  NOT NULL,
    ultima_medicion   datetime2(3)  NOT NULL,
    CONSTRAINT PK_Obra_Titular PRIMARY KEY (id_obra, rut)
);

IF OBJECT_ID('dw.Informante_Persona') IS NULL
CREATE TABLE dw.Informante_Persona (
    id_informante      int           NOT NULL CONSTRAINT PK_Informante_Persona PRIMARY KEY,  -- ID_INFORMANTE
    rut                nvarchar(20)  NULL,
    tipo_informante    int           NULL,
    nombres            nvarchar(200) NULL,
    apellido_paterno   nvarchar(200) NULL,
    apellido_materno   nvarchar(200) NULL,
    nombre_completo    AS CAST(LTRIM(RTRIM(CONCAT(nombres, ' ', apellido_paterno, ' ', apellido_materno))) AS nvarchar(600)),
    nacionalidad       int           NULL,
    genero             int           NULL,
    cod_region         int           NULL,
    cod_provincia      int           NULL,
    cod_comuna         int           NULL,
    direccion          nvarchar(400) NULL,
    telefono_fijo      nvarchar(50)  NULL,
    telefono_movil     nvarchar(50)  NULL,
    email              nvarchar(200) NULL,
    fecha_atributos    datetime2(3)  NOT NULL
);
GO

/* ---------- derechos (catálogo de Derechos Concedidos) ---------- */

/* 1:N con la obra, sin clave natural confiable: (obra, expediente, solicitud,
   ejercicio) todavía repite 7 filas. Ver docs/PREGUNTAS-OSCAR.md §1. El
   catálogo llega como foto completa: cada carga lo reemplaza entero (DELETE +
   INSERT en una transacción, nunca DROP).
   id_obra se resuelve por codigo y puede quedar NULL: el catálogo trae
   derechos de obras que no tienen mediciones. */
IF OBJECT_ID('dw.Derecho') IS NULL
CREATE TABLE dw.Derecho (
    id_derecho             int IDENTITY  NOT NULL CONSTRAINT PK_Derecho PRIMARY KEY,
    codigo_obra            nvarchar(50)  NOT NULL,
    id_obra                int           NULL CONSTRAINT FK_Derecho_Obra REFERENCES dw.Obra,
    codigo_expediente      nvarchar(50)  NULL,
    n_solicitud            int           NULL,
    ejercicio              nvarchar(100) NULL,
    es_permanente          AS CAST(CASE WHEN ejercicio LIKE N'Perm%' THEN 1 ELSE 0 END AS bit),
    unidad_origen          nvarchar(20)  NOT NULL,
    factor_ls              float         NULL,    -- de etl.Unidad_Caudal; NULL = no volumétrica
    q_enero                float NULL, q_febrero   float NULL, q_marzo     float NULL,
    q_abril                float NULL, q_mayo      float NULL, q_junio     float NULL,
    q_julio                float NULL, q_agosto    float NULL, q_septiembre float NULL,
    q_octubre              float NULL, q_noviembre float NULL, q_diciembre float NULL,
    caudal_anual_promedio  float         NULL,
    -- en L/s; NULL si la unidad no es volumétrica
    caudal_anual_promedio_ls AS (caudal_anual_promedio * factor_ls),
    id_carga               int           NOT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Derecho_Obra' AND object_id = OBJECT_ID('dw.Derecho'))
    CREATE INDEX IX_Derecho_Obra ON dw.Derecho (id_obra) INCLUDE (codigo_obra, caudal_anual_promedio, factor_ls);
GO

/* ---------- funciones auxiliares ---------- */

-- RUT normalizado: sin puntos, sin espacios, DV en mayúscula ('9.319392-k' -> '9319392-K').
CREATE OR ALTER FUNCTION etl.fn_rut_normalizado (@rut nvarchar(30))
RETURNS nvarchar(20)
WITH SCHEMABINDING
AS
BEGIN
    RETURN NULLIF(UPPER(REPLACE(REPLACE(LTRIM(RTRIM(@rut)), N'.', N''), N' ', N'')), N'');
END;
GO

-- Restablece la ejecución si el chequeo inicial la detuvo.
SET NOEXEC OFF;
GO
