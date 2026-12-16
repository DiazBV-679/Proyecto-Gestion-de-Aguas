/* ===========================================================================
   01 — Control de cargas, reglas de validación y canal de rechazo
   ---------------------------------------------------------------------------
   etl.Version_Esquema  el pipeline la consulta al arrancar y aborta si la base
                        no tiene la versión que espera (evita que el SQL de la
                        base y el del repo diverjan en silencio).
   etl.Entrega          una entrega de la DGA (una carpeta del lake). Su fecha
                        decide qué fila sobrevive cuando dos entregas traen el
                        mismo (obra, instante): gana la entrega más reciente,
                        no la que se cargó último.
   etl.Carga            una corrida del pipeline.
   etl.Carga_Archivo    un archivo procesado dentro de una corrida. Por
                        (ruta, tamaño, etag) el pipeline sabe qué ya procesó.
   etl.Regla            reglas de validación como configuración con vigencia
                        (DISENO-DESTINO.md §5.1), no constantes en un dataflow.
   etl.Unidad_Caudal    factor de cada unidad de los derechos a L/s.
   dq.Rechazo           la fila rechazada completa, en JSON, con su corrida.
   =========================================================================== */

IF OBJECT_ID('etl.Version_Esquema') IS NULL
CREATE TABLE etl.Version_Esquema (
    version      int           NOT NULL CONSTRAINT PK_Version_Esquema PRIMARY KEY,
    aplicada_en  datetime2(0)  NOT NULL CONSTRAINT DF_Version_Esquema_Fecha DEFAULT SYSUTCDATETIME(),
    descripcion  nvarchar(400) NOT NULL
);
GO

IF OBJECT_ID('etl.Entrega') IS NULL
CREATE TABLE etl.Entrega (
    id_entrega     int IDENTITY  NOT NULL CONSTRAINT PK_Entrega PRIMARY KEY,
    carpeta        nvarchar(400) NOT NULL CONSTRAINT UQ_Entrega_Carpeta UNIQUE,
    fecha_entrega  date          NOT NULL,   -- la que fija la DGA, no la de carga
    descripcion    nvarchar(400) NULL
);
GO

IF OBJECT_ID('etl.Carga') IS NULL
CREATE TABLE etl.Carga (
    id_carga          int IDENTITY  NOT NULL CONSTRAINT PK_Carga PRIMARY KEY,
    id_entrega        int           NOT NULL CONSTRAINT FK_Carga_Entrega REFERENCES etl.Entrega,
    run_id_pipeline   nvarchar(100) NULL,     -- @pipeline().RunId de Synapse
    inicio            datetime2(0)  NOT NULL CONSTRAINT DF_Carga_Inicio DEFAULT SYSUTCDATETIME(),
    fin               datetime2(0)  NULL,
    estado            varchar(20)   NOT NULL CONSTRAINT DF_Carga_Estado DEFAULT 'EN_CURSO',
    detalle           nvarchar(max) NULL,
    CONSTRAINT CK_Carga_Estado CHECK (estado IN ('EN_CURSO', 'OK', 'FALLIDA'))
);
GO

IF OBJECT_ID('etl.Carga_Archivo') IS NULL
CREATE TABLE etl.Carga_Archivo (
    id_carga_archivo    int IDENTITY  NOT NULL CONSTRAINT PK_Carga_Archivo PRIMARY KEY,
    id_carga            int           NOT NULL CONSTRAINT FK_CargaArchivo_Carga REFERENCES etl.Carga,
    ruta                nvarchar(800) NOT NULL,
    tamano_bytes        bigint        NULL,
    etag                nvarchar(200) NULL,
    tipo                varchar(20)   NOT NULL,   -- MEDICIONES | DERECHOS
    estado              varchar(20)   NOT NULL CONSTRAINT DF_CargaArchivo_Estado DEFAULT 'EN_CURSO',
    inicio              datetime2(0)  NOT NULL CONSTRAINT DF_CargaArchivo_Inicio DEFAULT SYSUTCDATETIME(),
    fin                 datetime2(0)  NULL,
    filas_leidas        bigint        NULL,
    filas_rechazadas    bigint        NULL,
    filas_colapsadas    bigint        NULL,   -- repetidas dentro del archivo (fan-out)
    filas_insertadas    bigint        NULL,
    filas_actualizadas  bigint        NULL,   -- ganaron contra una fila ya cargada
    filas_descartadas   bigint        NULL,   -- perdieron contra una fila ya cargada
    metricas_anuladas   bigint        NULL,
    detalle             nvarchar(max) NULL,
    CONSTRAINT CK_CargaArchivo_Estado CHECK (estado IN ('EN_CURSO', 'OK', 'FALLIDA')),
    CONSTRAINT CK_CargaArchivo_Tipo   CHECK (tipo IN ('MEDICIONES', 'DERECHOS'))
);
CREATE INDEX IX_CargaArchivo_Ruta ON etl.Carga_Archivo (ruta, tamano_bytes, etag) INCLUDE (estado);
GO

/* Reglas. `valor` es numérico; las de fecha se expresan como año o como días
   de tolerancia. `accion`: RECHAZA_FILA o ANULA_METRICA. Para cambiar un
   criterio se cierra la vigencia de la fila actual y se inserta otra: así
   queda registro de desde cuándo rige. */
IF OBJECT_ID('etl.Regla') IS NULL
CREATE TABLE etl.Regla (
    codigo         varchar(50)   NOT NULL,
    vigente_desde  date          NOT NULL,
    vigente_hasta  date          NULL,
    valor          float         NULL,
    accion         varchar(20)   NOT NULL,
    descripcion    nvarchar(400) NOT NULL,
    CONSTRAINT PK_Regla PRIMARY KEY (codigo, vigente_desde),
    CONSTRAINT CK_Regla_Accion CHECK (accion IN ('RECHAZA_FILA', 'ANULA_METRICA'))
);
GO

MERGE etl.Regla AS t
USING (VALUES
    ('FECHA_MEDICION_NULA',      NULL,    'RECHAZA_FILA',  N'Sin fecha de medición no hay medición que ubicar en el tiempo'),
    ('FECHA_MEDICION_ANIO_MIN',  2018,    'RECHAZA_FILA',  N'Año mínimo plausible, acordado el 2026-11-03'),
    ('FECHA_MEDICION_FUTURA',    1,       'RECHAZA_FILA',  N'Días de tolerancia sobre la fecha de carga. Ver docs/PREGUNTAS-OSCAR.md §4'),
    ('OBRA_SIN_ID',              NULL,    'RECHAZA_FILA',  N'Sin ID_OBRA_CAPTACION ni CODIGO la medición no pertenece a ninguna obra'),
    ('SIN_METRICAS',             NULL,    'RECHAZA_FILA',  N'Ninguna de caudal, altura, nivel o totalizador: no hay nada medido'),
    ('CAUDAL_NEGATIVO',          0,       'ANULA_METRICA', N'Caudal bajo este valor se anula; el resto de la fila entra'),
    ('CAUDAL_MAX_SUBTERRANEO',   200,     'ANULA_METRICA', N'L/s, NATURALEZA = 1. Acordado con la DGA'),
    ('CAUDAL_MAX_SUPERFICIAL',   1000000, 'ANULA_METRICA', N'L/s, NATURALEZA = 2. Acordado con la DGA'),
    ('TOTALIZADOR_NEGATIVO',     0,       'ANULA_METRICA', N'Incluye el -1,84E+19 (-2^64) que trae el origen por desborde'),
    ('TOTALIZADOR_MAX',          9.2e18,  'ANULA_METRICA', N'Fuera del rango de bigint no es una lectura de contador'),
    ('UMBRAL_RECHAZO_PCT',       5,       'RECHAZA_FILA',  N'Si un archivo rechaza más de este % de filas, la corrida falla')
) AS s (codigo, valor, accion, descripcion)
ON t.codigo = s.codigo AND t.vigente_hasta IS NULL
WHEN NOT MATCHED THEN
    INSERT (codigo, vigente_desde, valor, accion, descripcion)
    VALUES (s.codigo, '2026-11-03', s.valor, s.accion, s.descripcion);
GO

/* Factor de conversión a L/s. NULL = unidad no volumétrica o desconocida:
   el derecho se guarda con su valor de origen y queda fuera de las sumas. */
IF OBJECT_ID('etl.Unidad_Caudal') IS NULL
CREATE TABLE etl.Unidad_Caudal (
    unidad     nvarchar(20)  NOT NULL CONSTRAINT PK_Unidad_Caudal PRIMARY KEY,
    factor_ls  float         NULL,
    nota       nvarchar(200) NULL
);
GO

MERGE etl.Unidad_Caudal AS t
USING (VALUES
    (N'Lt/s',      1.0,                           NULL),
    (N'Lt/min',    1.0 / 60,                      NULL),
    (N'm3/s',      1000.0,                        NULL),
    (N'm3/h',      1000.0 / 3600,                 NULL),
    (N'm3/año',    1000.0 / (365.0 * 86400),      N'Año de 365 días'),
    (N'Mm3/año',   1.0e9 / (365.0 * 86400),       N'Millones de m3; año de 365 días'),
    (N'Acciones',  NULL,                          N'Requiere factor por junta que la DGA no ha entregado'),
    (N'Regadores', NULL,                          N'Requiere factor por junta que la DGA no ha entregado'),
    (N'',          NULL,                          N'Sin unidad en el origen. Ver docs/PREGUNTAS-OSCAR.md §2')
) AS s (unidad, factor_ls, nota)
ON t.unidad = s.unidad
WHEN NOT MATCHED THEN INSERT (unidad, factor_ls, nota) VALUES (s.unidad, s.factor_ls, s.nota);
GO

IF OBJECT_ID('dq.Rechazo') IS NULL
CREATE TABLE dq.Rechazo (
    id_rechazo        bigint IDENTITY NOT NULL CONSTRAINT PK_Rechazo PRIMARY KEY,
    id_carga_archivo  int            NOT NULL CONSTRAINT FK_Rechazo_CargaArchivo REFERENCES etl.Carga_Archivo,
    fecha_rechazo     datetime2(0)   NOT NULL CONSTRAINT DF_Rechazo_Fecha DEFAULT SYSUTCDATETIME(),
    nivel             varchar(10)    NOT NULL,   -- FILA | METRICA
    motivo            varchar(50)    NOT NULL,   -- = etl.Regla.codigo
    id_obra           int            NULL,
    codigo            nvarchar(50)   NULL,
    fecha_medicion    datetime2(3)   NULL,
    payload_gz        varbinary(max) NULL,       -- COMPRESS de la fila de stg en JSON (solo nivel FILA)
    payload           AS CAST(DECOMPRESS(payload_gz) AS nvarchar(max)),   -- para leerlo (ver 05d)
    reprocesado_en    datetime2(0)   NULL,
    CONSTRAINT CK_Rechazo_Nivel CHECK (nivel IN ('FILA', 'METRICA'))
);
CREATE INDEX IX_Rechazo_Archivo ON dq.Rechazo (id_carga_archivo, motivo);
GO
