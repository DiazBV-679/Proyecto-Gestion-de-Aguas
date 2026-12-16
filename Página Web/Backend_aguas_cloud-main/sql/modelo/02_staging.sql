/* ===========================================================================
   02 — Staging: el contrato de entrada
   ---------------------------------------------------------------------------
   stg.Medicion_Carga recibe UN archivo parquet a la vez (la actividad Copy de
   Synapse hace TRUNCATE antes de copiar). Las columnas y los tipos son los del
   parquet tipado de la entrega 11-09 (dataset 11092026_*), más
   NOMBRE_JUNTA_VIGILANCIA, que llega desde la entrega 23-10. La Copy mapea por
   nombre: lo que un archivo no trae queda en NULL (la 11-09 no trae el nombre
   de la junta; la 23-10 no trae CONTACTO_RAW ni CONTACTO_PARSEADO).

   Esta tabla ES el contrato de datos: si mañana la DGA entrega por API en vez
   de por archivo, lo que cambia es cómo se llena stg; nada de lo que viene
   después. Por eso los nombres son los del origen y no los del modelo.

   Largos: el máximo medido en la entrega 23-10, con holgura de 2x o más para
   que una entrega nueva no haga fallar la Copy por truncamiento.

   FECHAS COMO bigint: los parquet de las dos entregas (DuckDB en la 11-09,
   Arrow en la 23-10) codifican las fechas como INT64 con el tipo lógico
   Timestamp(isAdjustedToUTC=false) y sin "converted type". La actividad Copy
   de Synapse no reconoce ese tipo y las entrega como el entero de debajo:
   microsegundos desde 1970-01-01. Se reciben así y etl.fn_us_a_datetime2 las
   convierte en el procedimiento (medido el 2026-11-03, primer Debug con Reg_7).

   id_fila: orden de llegada dentro del archivo. Desempata, como último
   criterio, dos filas idénticas en (obra, instante, FECHA_ORIGEN).
   =========================================================================== */

IF OBJECT_ID('stg.Medicion_Carga') IS NULL
CREATE TABLE stg.Medicion_Carga (
    id_fila                   bigint IDENTITY NOT NULL,
    ID_MED_OBR                int            NULL,
    ID_INFORMANTE             int            NULL,
    ID_JUNTA                  int            NULL,
    NOMBRE_JUNTA_VIGILANCIA   nvarchar(200)  NULL,
    REGION                    int            NULL,
    PROVINCIA                 int            NULL,
    COMUNA                    int            NULL,
    UTM_NORTE                 float          NULL,
    UTM_ESTE                  float          NULL,
    HUSO                      int            NULL,
    CODIGO                    nvarchar(50)   NULL,
    NATURALEZA                int            NULL,
    COD_CUENCA                int            NULL,
    NOM_CUENCA                nvarchar(200)  NULL,
    COD_ACUIFERO              int            NULL,
    NOM_ACUIFERO              nvarchar(200)  NULL,
    SECTOR_SHA                nvarchar(200)  NULL,
    COD_SUBCUENCA             int            NULL,
    NOM_SUBCUENCA             nvarchar(200)  NULL,
    COD_SUBSUBCUENCA          int            NULL,
    NOM_SUBSUBCUENCA          nvarchar(200)  NULL,
    COD_FUENTE_SUPERFICIAL    int            NULL,
    NOM_FUENTE_SUPERFICIAL    nvarchar(200)  NULL,
    NOMBRE_FUENTE             nvarchar(200)  NULL,
    EXTRAE_CANAL              bit            NULL,
    NOMBRE_CANAL              nvarchar(200)  NULL,
    APR                       bit            NULL,
    PUNTOALT                  bit            NULL,
    TIENE_MOTOBOMBA           bit            NULL,
    TIENE_BOCATOMA            bit            NULL,
    TIPO_BOCATOMA             nvarchar(50)   NULL,
    DESCARGA_CAUCE_NATURAL    bit            NULL,
    HABILITADA                bit            NULL,
    MOTIVO_DESHABILITADA      nvarchar(50)   NULL,
    MOTIVO_OTRA               nvarchar(1000) NULL,
    ESTADO_OBRA               int            NULL,
    MOTIVO_CAMBIO_ESTADO      nvarchar(1000) NULL,
    FECHA_CAMBIO_ESTADO       bigint         NULL,   -- µs desde 1970 (ver nota de fechas)
    MOTIVO_CAMBIO_INFORMANTE  nvarchar(1000) NULL,
    NOMBRE_OBRA               nvarchar(300)  NULL,
    TIPO_OBRA                 int            NULL,
    COD_SECTOR_SHA            int            NULL,
    REPRESENTA_JUNTA          bit            NULL,
    PARTE_JUNTA               bit            NULL,
    TIPO_DERECHO              int            NULL,
    CAUDAL_ENERO              float          NULL,
    CAUDAL_FEBRERO            float          NULL,
    CAUDAL_MARZO              float          NULL,
    CAUDAL_ABRIL              float          NULL,
    CAUDAL_MAYO               float          NULL,
    CAUDAL_JUNIO              float          NULL,
    CAUDAL_JULIO              float          NULL,
    CAUDAL_AGOSTO             float          NULL,
    CAUDAL_SEPTIEMBRE         float          NULL,
    CAUDAL_OCTUBRE            float          NULL,
    CAUDAL_NOVIEMBRE          float          NULL,
    CAUDAL_DICIEMBRE          float          NULL,
    VOLUMEN_ANUAL             float          NULL,
    RUT_INF                   nvarchar(30)   NULL,
    TIP_INF                   int            NULL,
    NOMB_INF                  nvarchar(200)  NULL,
    A_PAT_INF                 nvarchar(200)  NULL,
    A_MAT_INF                 nvarchar(200)  NULL,
    NACIONALIDAD              int            NULL,
    GEN_INF                   int            NULL,
    REG_INF                   int            NULL,
    PROV_INF                  int            NULL,
    COM_INF                   int            NULL,
    DIR_INF                   nvarchar(400)  NULL,
    TEL_FIJ_INF               nvarchar(50)   NULL,
    TEL_MOV_INF               nvarchar(50)   NULL,
    EMAIL_INF                 nvarchar(200)  NULL,
    RUT_USU                   nvarchar(30)   NULL,
    TIP_USU                   int            NULL,
    NOMB_USU                  nvarchar(400)  NULL,
    A_PAT_USU                 nvarchar(200)  NULL,
    A_MAT_USU                 nvarchar(200)  NULL,
    REG_USU                   int            NULL,
    PRO_USU                   int            NULL,
    COM_USU                   int            NULL,
    GEN_USU                   int            NULL,
    DIR_USU                   nvarchar(400)  NULL,
    TEL_FIJ_USU               nvarchar(50)   NULL,
    TEL_MOV_USU               nvarchar(50)   NULL,
    EMAIL_USU                 nvarchar(200)  NULL,
    ID_MED                    bigint         NULL,   -- medido: = ID_MED_OBR en el 100 %; no es clave de medición
    ID_OBRA_CAPTACION         int            NULL,
    CANAL_TRANSMISION         int            NULL,
    TIPO_MEDICION             int            NULL,
    FECHA_MEDICION            bigint         NULL,   -- µs desde 1970 (ver nota de fechas)
    FECHA_ORIGEN              bigint         NULL,   -- µs desde 1970 (ver nota de fechas)
    CAUDAL                    float          NULL,
    ALTURA_LIMNIMETRICA       float          NULL,
    TOTALIZADOR               float          NULL,
    NIVEL_FREATICO            float          NULL,
    RUT_EMPRESA               nvarchar(30)   NULL,
    CONTACTO_RAW              nvarchar(max)  NULL,   -- solo entrega 11-09
    CONTACTO_PARSEADO         bit            NULL    -- solo entrega 11-09
);
GO

/* Catálogo de Derechos Concedidos: Derechos_Obras.parquet, ya con espacios
   recortados y coma decimal convertida (derechos_a_parquet.py). Es una foto
   completa del catálogo, no un delta. */
IF OBJECT_ID('stg.Derecho_Carga') IS NULL
CREATE TABLE stg.Derecho_Carga (
    id_fila                bigint IDENTITY NOT NULL,
    CODIGO_OBRA            nvarchar(50)  NULL,
    CODIGO_EXP_DERECHO     nvarchar(50)  NULL,
    N_SOLICITUD            int           NULL,
    Q_ENERO                float         NULL,
    Q_FEBRERO              float         NULL,
    Q_MARZO                float         NULL,
    Q_ABRIL                float         NULL,
    Q_MAYO                 float         NULL,
    Q_JUNIO                float         NULL,
    Q_JULIO                float         NULL,
    Q_AGOSTO               float         NULL,
    Q_SEPTIEMBRE           float         NULL,
    Q_OCTUBRE              float         NULL,
    Q_NOVIEMBRE            float         NULL,
    Q_DICIEMBRE            float         NULL,
    EJERCICIO_DEL_DERECHO  nvarchar(100) NULL,
    CAUDAL_ANUAL_PROMEDIO  float         NULL,
    UNIDAD_DE_CAUDAL       nvarchar(20)  NULL
);
GO

/* Resultado del script de georreferenciación (generar_mascara_cuencas.py):
   lo escribe el script, lo aplica etl.usp_aplicar_georreferenciacion. */
IF OBJECT_ID('stg.Obra_Geo') IS NULL
CREATE TABLE stg.Obra_Geo (
    id_obra            int           NOT NULL CONSTRAINT PK_stg_Obra_Geo PRIMARY KEY,
    huso_resuelto      tinyint       NULL,
    lat                decimal(9,6)  NULL,
    lon                decimal(9,6)  NULL,
    coordenada_valida  bit           NULL
);
GO
