/* ===========================================================================
   04 — El hecho: dw.Medicion
   ---------------------------------------------------------------------------
   Una fila por (obra, instante de medición). Decisión del 2026-11-03, que
   reemplaza la clave hash de DISENO-DESTINO.md §4:

   - Medido sobre la entrega 23-10: (obra, fecha) y (obra, fecha, medidas)
     difieren en 85 casos de 35,4 M. El instante identifica la medición; el
     hash sobre las medidas no aporta y cuesta 16 B por fila más un índice.
   - Cuando dos filas traen el mismo (obra, instante) gana, en este orden:
       1. la de FECHA_ORIGEN más reciente (la corrección más nueva);
       2. la de la entrega más reciente (etl.Entrega.fecha_entrega), sin
          importar en qué orden se cargaron;
       3. dentro de un archivo, la última en llegar (stg.id_fila).
     El fan-out del origen (la misma medición repetida por cada titular, 11,9 %
     de la entrega 23-10) colapsa por construcción.

   Diferencias de tipo con §3.1, por lo que trae el origen:
   - Métricas en float y no decimal(15,6): el origen es DOUBLE y trae 2E+20 en
     NIVEL_FREATICO y 1,7E+25 en TOTALIZADOR. float guarda el valor exacto del
     origen en 8 B; decimal(15,6) desborda y ocupa 9 B.
   - fecha_medicion en datetime2(3): hay instantes con milisegundos (.417) que
     con precisión de segundo se fundirían.

   ~68 B por fila de datos. A ~146 M de filas brutas (antes de colapsar) son
   del orden de 10-12 GB con índices, contra ~84 GB en el modelo actual.
   =========================================================================== */

IF OBJECT_ID('dw.Medicion') IS NULL
CREATE TABLE dw.Medicion (
    id_obra              int           NOT NULL,
    fecha_medicion       datetime2(3)  NOT NULL,
    fecha_dia            AS CAST(fecha_medicion AS date) PERSISTED NOT NULL,
    fecha_origen         datetime2(0)  NULL,        -- marca del sistema emisor; NULL si venía inválida
    canal_transmision    tinyint       NULL,
    tipo_medicion        tinyint       NULL,
    caudal               float         NULL,        -- L/s
    altura_limnimetrica  float         NULL,
    nivel_freatico       float         NULL,
    totalizador          float         NULL,
    id_informante        int           NULL,
    fecha_entrega        date          NOT NULL,    -- de la entrega que aportó la fila ganadora
    id_carga             int           NOT NULL,
    CONSTRAINT PK_Medicion PRIMARY KEY CLUSTERED (id_obra, fecha_dia, fecha_medicion)
        WITH (DATA_COMPRESSION = PAGE)
);
GO

/* "Una fila por instante" la garantiza la PK: fecha_dia es función de
   fecha_medicion, así que (id_obra, fecha_dia, fecha_medicion) es único sí y
   solo si (id_obra, fecha_medicion) lo es. El MERGE debe buscar por las tres
   columnas para que sea un seek sobre la clave agrupada. */

/* SIN columnstore no agrupado (probado el 2026-11-04): un NCCI siempre
   incluye la clave agrupada como localizador de fila, y fecha_dia es
   calculada, lo que SQL rechaza ("Columnstore index cannot include a computed
   column implicitly or explicitly"). Las agregaciones pesadas son solo las
   del refresco de api (etl.usp_refrescar_api) y corren en modo batch sobre
   rowstore (nivel de compatibilidad 150+). Si ese refresco resulta lento: hacer
   fecha_dia una columna normal (la llena el MERGE, con un CHECK contra
   fecha_medicion), reconstruir la PK y recién ahí crear el NCCI. */
GO

IF NOT EXISTS (SELECT 1 FROM etl.Version_Esquema WHERE version = 1)
    INSERT etl.Version_Esquema (version, descripcion)
    VALUES (1, N'Modelo nuevo: esquemas, control, staging, dimensiones y hecho (sql/modelo/00-04)');
GO
