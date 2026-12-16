/* ===========================================================================
   07 — Vistas de compatibilidad (etapa 1 de DISENO-DESTINO.md §8)
   ---------------------------------------------------------------------------
   Una vista por cada tabla que la API lee hoy, con el MISMO nombre, las
   MISMAS columnas en el mismo orden y los MISMOS tipos, construida sobre api
   (y dw donde api no alcanza). Así el corte (08) es renombrar: el backend no
   cambia una línea.

   Se crean en stg_compat para validarlas al lado de las tablas reales; 08
   las mueve a dw con ALTER SCHEMA ... TRANSFER.

   Tabla actual               Grano que se replica        Sale de
   -------------------------  --------------------------  ----------------------------
   Puntos_Mapa                (obra, canal)               api.Obra ⋈ api.Obra_Canal
   Series_Tiempo              (coordenada, día)           api.Punto_Dia ⋈ api.Obra
   Cuenca_Stats               (subsubcuenca, región)      api.Obra
   Filtros_Reactivos_Stats    cuenca / subcuenca          api.Obra
   Cuencas_Regiones           (subsubcuenca, región)      api.Cuenca
   Informante                 (coordenada, informante)    api.Informante_Obra ⋈ dw.Informante_Persona
   Usuario, Usuario_Obra      titular / (titular, obra)   dw.Titular ⋈ dw.Obra_Titular ⋈ api.Obra
   Mediciones_full            medición                    dw.Medicion ⋈ dw.Obra ⋈ api.Obra

   COMPATIBILIDAD LITERAL, incluso en lo que está mal: Puntos_Mapa sigue con
   una fila por (obra, canal) porque /puntos/info recompone los canales desde
   esas filas, y Series_Tiempo sigue agrupando por coordenada. Los arreglos de
   grano (§7.7) llegan cuando los routers lean api directo, no aquí.

   Lo que SÍ cambia de número, y está bien que cambie (§7.9):
   - Ya no hay filas repetidas por titular (fan-out): los conteos de
     mediciones (n_mediciones, total_mediciones, CANTIDAD_REPORTES, la
     descarga) bajan ~12 %.
   - Hay más obras (8.898 contra 6.227) y fechas desde 2018.
   - Huso: el resuelto (18/19, 05e), no el HUSO de origen (1/2, no confiable).
   - NOMBRE_COMPLETO_USUARIO es el titular principal de la obra (el
     registrado primero, ver api.Obra en 06), no el de cada fila repetida.
   - Mediciones fuera de rango de decimal(15,6) (nivel freático de hasta
     2e20) salen NULL en Mediciones_full: la tabla vieja no podía guardarlas.

   Lo que la vista NO puede replicar:
   - /system y /cache leen el conteo de Mediciones_full de
     sys.dm_db_partition_stats, que no tiene filas para una vista: devuelven
     NULL hasta que esos dos endpoints cuenten de otra forma (cambio de
     backend, semana del 9).
   =========================================================================== */

IF SCHEMA_ID('stg_compat') IS NULL EXEC (N'CREATE SCHEMA stg_compat');
GO

/* ---------- Puntos_Mapa ---------- */
CREATE OR ALTER VIEW stg_compat.Puntos_Mapa AS
SELECT
    o.utm_norte                                                     AS UTM_Norte,
    o.utm_este                                                      AS UTM_Este,
    CAST(o.huso_resuelto AS int)                                    AS Huso,
    o.cod_region                                                    AS Region,
    o.cod_provincia                                                 AS Provincia,
    o.cod_comuna                                                    AS Comuna,
    o.cod_cuenca                                                    AS Cod_Cuenca,
    CAST(o.nom_cuenca AS varchar(300))                              AS Nom_Cuenca,
    o.cod_subcuenca                                                 AS Cod_Subcuenca,
    CAST(o.nom_subcuenca AS varchar(300))                           AS Nom_Subcuenca,
    o.cod_subsubcuenca                                              AS Cod_Subsubcuenca,
    CAST(o.nom_subsubcuenca AS varchar(300))                        AS Nom_Subsubcuenca,
    o.caudal_suma / NULLIF(o.caudal_n, 0)                           AS caudal_promedio,
    o.caudal_min                                                    AS caudal_minimo,
    o.caudal_max                                                    AS caudal_maximo,
    SQRT(o.caudal_m2 / NULLIF(o.caudal_n - 1, 0))                   AS caudal_desviacion_estandar,
    CAST(c.n_mediciones AS int)                                     AS n_mediciones,
    CAST(o.codigo AS varchar(200))                                  AS codigo,
    o.es_pozo_subterraneo                                           AS es_pozo_subterraneo,
    o.cod_sector_sha                                                AS COD_SECTOR_SHA,
    CAST(o.sector_sha AS varchar(500))                              AS SECTOR_SHA,
    CAST(o.apr AS int)                                              AS APR,
    CAST(o.id_junta AS decimal(18,0))                               AS ID_JUNTA,
    CAST(o.parte_junta AS int)                                      AS PARTE_JUNTA,
    CAST(o.representa_junta AS int)                                 AS REPRESENTA_JUNTA,
    CAST(c.canal_transmision AS int)                                AS CANAL_TRANSMISION,
    o.tipo_derecho                                                  AS TIPO_DERECHO,
    o.volumen_anual                                                 AS VOLUMEN_ANUAL,
    o.caudal_enero AS CAUDAL_ENERO, o.caudal_febrero AS CAUDAL_FEBRERO, o.caudal_marzo AS CAUDAL_MARZO,
    o.caudal_abril AS CAUDAL_ABRIL, o.caudal_mayo AS CAUDAL_MAYO, o.caudal_junio AS CAUDAL_JUNIO,
    o.caudal_julio AS CAUDAL_JULIO, o.caudal_agosto AS CAUDAL_AGOSTO, o.caudal_septiembre AS CAUDAL_SEPTIEMBRE,
    o.caudal_octubre AS CAUDAL_OCTUBRE, o.caudal_noviembre AS CAUDAL_NOVIEMBRE, o.caudal_diciembre AS CAUDAL_DICIEMBRE,
    CAST(o.titular_principal AS varchar(900))                       AS NOMBRE_COMPLETO_USUARIO
FROM api.Obra o
JOIN api.Obra_Canal c ON c.id_obra = o.id_obra;
GO

/* ---------- Series_Tiempo ----------
   Una fila por coordenada y día, como la tabla vieja: dos obras con la misma
   coordenada (§2.2) dan un solo punto, con la media de las mediciones de
   ambas. El agrupamiento ya viene hecho en api.Punto_Dia (06): agruparlo aquí
   costaba 2,4 s por serie de cuenca grande. Los códigos de nivel salen de
   Punto_Dia, no de Obra, para que el filtro llegue al columnstore; nombres y
   coordenada salen de la obra que identifica al punto (todas las del grupo
   comparten esos valores). */
CREATE OR ALTER VIEW stg_compat.Series_Tiempo AS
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
    -- v8: extremos reales del día. Columnas nuevas al final: la tabla vieja no
    -- las tenía, y los routers que no las piden no cambian.
    p.caudal_min                                             AS CAUDAL_MIN,
    p.caudal_max                                             AS CAUDAL_MAX
FROM api.Punto_Dia p
JOIN api.Obra o ON o.id_obra = p.id_punto;
GO

/* ---------- Cuenca_Stats ----------
   Desviación de la subsubcuenca combinando el M2 de cada obra (Chan; ver
   06_api.sql). El GREATEST(…, 0) absorbe el -1e-12 que puede dejar el
   redondeo cuando la varianza real es 0. */
CREATE OR ALTER VIEW stg_compat.Cuenca_Stats AS
SELECT
    Cod_Cuenca, CAST(Nom_Cuenca AS varchar(300)) AS Nom_Cuenca,
    Cod_Subcuenca, CAST(Nom_Subcuenca AS varchar(300)) AS Nom_Subcuenca,
    Cod_Subsubcuenca, CAST(Nom_Subsubcuenca AS varchar(300)) AS Nom_Subsubcuenca,
    Cod_Region,
    suma / NULLIF(n, 0)                                                        AS caudal_promedio,
    caudal_minimo,
    caudal_maximo,
    SQRT(GREATEST(m2 + suma_n_media2 - SQUARE(suma) / NULLIF(n, 0), 0) / NULLIF(n - 1, 0)) AS caudal_desviacion_estandar,
    total_puntos_unicos,
    total_mediciones,
    puntos_con_derechos,
    volumen_anual_total,
    caudal_enero_sum, caudal_febrero_sum, caudal_marzo_sum, caudal_abril_sum,
    caudal_mayo_sum, caudal_junio_sum, caudal_julio_sum, caudal_agosto_sum,
    caudal_septiembre_sum, caudal_octubre_sum, caudal_noviembre_sum, caudal_diciembre_sum
FROM (
    SELECT
        cod_cuenca AS Cod_Cuenca, nom_cuenca AS Nom_Cuenca,
        cod_subcuenca AS Cod_Subcuenca, nom_subcuenca AS Nom_Subcuenca,
        cod_subsubcuenca AS Cod_Subsubcuenca, nom_subsubcuenca AS Nom_Subsubcuenca,
        cod_region AS Cod_Region,
        CAST(SUM(caudal_n) AS float)                                                AS n,
        SUM(caudal_suma)                                                            AS suma,
        SUM(caudal_m2)                                                              AS m2,
        SUM(caudal_n * SQUARE(caudal_suma / NULLIF(caudal_n, 0)))                   AS suma_n_media2,
        MIN(caudal_min)                                                             AS caudal_minimo,
        MAX(caudal_max)                                                             AS caudal_maximo,
        COUNT(DISTINCT CONCAT(utm_norte, '-', utm_este))                            AS total_puntos_unicos,
        CAST(SUM(n_mediciones) AS int)                                              AS total_mediciones,
        COUNT(DISTINCT CASE WHEN tipo_derecho IS NOT NULL THEN CONCAT(utm_norte, '-', utm_este) END) AS puntos_con_derechos,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN volumen_anual END), 0)    AS volumen_anual_total,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN caudal_enero END), 0)     AS caudal_enero_sum,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN caudal_febrero END), 0)   AS caudal_febrero_sum,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN caudal_marzo END), 0)     AS caudal_marzo_sum,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN caudal_abril END), 0)     AS caudal_abril_sum,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN caudal_mayo END), 0)      AS caudal_mayo_sum,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN caudal_junio END), 0)     AS caudal_junio_sum,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN caudal_julio END), 0)     AS caudal_julio_sum,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN caudal_agosto END), 0)    AS caudal_agosto_sum,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN caudal_septiembre END), 0) AS caudal_septiembre_sum,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN caudal_octubre END), 0)   AS caudal_octubre_sum,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN caudal_noviembre END), 0) AS caudal_noviembre_sum,
        ISNULL(SUM(CASE WHEN tipo_derecho IS NOT NULL THEN caudal_diciembre END), 0) AS caudal_diciembre_sum
    FROM api.Obra
    GROUP BY cod_cuenca, nom_cuenca, cod_subcuenca, nom_subcuenca,
             cod_subsubcuenca, nom_subsubcuenca, cod_region
) x;
GO

/* ---------- Filtros_Reactivos_Stats ----------
   avgMin/avgMax son, como en la tabla vieja, el mínimo y el máximo de las
   mediciones (no de promedios), pese al nombre. */
CREATE OR ALTER VIEW stg_compat.Filtros_Reactivos_Stats AS
SELECT CAST('cuenca' AS varchar(9))                       AS nivel,
       CAST(nom_cuenca AS varchar(300))                   AS nom_cuenca,
       CAST(NULL AS varchar(300))                         AS nom_subcuenca,
       MIN(caudal_min)                                    AS avgMin,
       MAX(caudal_max)                                    AS avgMax,
       COUNT(DISTINCT CONCAT(utm_norte, '-', utm_este))   AS total_puntos
FROM api.Obra
GROUP BY nom_cuenca
UNION ALL
SELECT CAST('subcuenca' AS varchar(9)),
       CAST(nom_cuenca AS varchar(300)),
       CAST(nom_subcuenca AS varchar(300)),
       MIN(caudal_min),
       MAX(caudal_max),
       COUNT(DISTINCT CONCAT(utm_norte, '-', utm_este))
FROM api.Obra
GROUP BY nom_cuenca, nom_subcuenca;
GO

/* ---------- Cuencas_Regiones ---------- */
CREATE OR ALTER VIEW stg_compat.Cuencas_Regiones AS
SELECT DISTINCT
    cod_cuenca                              AS Cod_Cuenca,
    CAST(nom_cuenca AS varchar(300))        AS Nom_Cuenca,
    cod_subcuenca                           AS Cod_Subcuenca,
    CAST(nom_subcuenca AS varchar(300))     AS Nom_Subcuenca,
    cod_subsubcuenca                        AS Cod_Subsubcuenca,
    CAST(nom_subsubcuenca AS varchar(300))  AS Nom_Subsubcuenca,
    cod_region                              AS Cod_Region
FROM api.Cuenca;
GO

/* ---------- Informante ---------- */
CREATE OR ALTER VIEW stg_compat.Informante AS
SELECT
    o.utm_norte                                       AS UTM_NORTE,
    o.utm_este                                        AS UTM_ESTE,
    CAST(p.nombres AS varchar(300))                   AS NOMB_INF,
    CAST(p.apellido_paterno AS varchar(300))          AS A_PAT_INF,
    CAST(p.apellido_materno AS varchar(300))          AS A_MAT_INF,
    o.cod_cuenca                                      AS COD_CUENCA,
    o.cod_subcuenca                                   AS COD_SUBCUENCA,
    o.cod_subsubcuenca                                AS COD_SUBSUBCUENCA,
    CAST(SUM(io.n_mediciones) AS int)                 AS CANTIDAD_REPORTES,
    CAST(MAX(io.ultima_medicion) AS datetime2(7))     AS ULTIMA_FECHA_MEDICION
FROM api.Informante_Obra io
JOIN api.Obra o               ON o.id_obra = io.id_obra
JOIN dw.Informante_Persona p  ON p.id_informante = io.id_informante
GROUP BY o.utm_norte, o.utm_este, p.nombres, p.apellido_paterno, p.apellido_materno,
         o.cod_cuenca, o.cod_subcuenca, o.cod_subsubcuenca;
GO

/* ---------- Usuario y Usuario_Obra ----------
   La tabla vieja tenía un Id_Usuario IDENTITY y el nombre como clave (fundía
   homónimos). Ahora el titular se identifica por RUT, y Id_Usuario es el
   cuerpo numérico del RUT: único (medido: 0 repetidos en 3.579 titulares) y
   determinístico, así que no hace falta numerar nada en cada consulta. Un
   DENSE_RANK hacía eso y costaba 6,7 s en /usuarios/top. Los 3 RUT no
   numéricos reciben un id negativo, que no choca con ningún RUT real. */
CREATE OR ALTER VIEW stg_compat.Usuario AS
SELECT ISNULL(TRY_CAST(LEFT(t.rut, CHARINDEX(N'-', t.rut + N'-') - 1) AS int), -ABS(CHECKSUM(t.rut))) AS Id_Usuario,
       CAST(LTRIM(RTRIM(t.nombre_completo)) AS varchar(200))  AS Nombre,
       COUNT(*)                                               AS N_Obras,
       ISNULL(SUM(o.n_mediciones), 0)                         AS N_Reportes
FROM dw.Titular t
JOIN dw.Obra_Titular ot ON ot.rut = t.rut
JOIN api.Obra o         ON o.id_obra = ot.id_obra
WHERE LTRIM(RTRIM(t.nombre_completo)) <> N''
GROUP BY t.rut, t.nombre_completo;
GO

CREATE OR ALTER VIEW stg_compat.Usuario_Obra AS
SELECT ISNULL(TRY_CAST(LEFT(t.rut, CHARINDEX(N'-', t.rut + N'-') - 1) AS int), -ABS(CHECKSUM(t.rut))) AS Id_Usuario,
       CAST(o.codigo AS varchar(200))           AS Codigo_Obra,
       o.utm_norte                              AS UTM_Norte,
       o.utm_este                               AS UTM_Este,
       o.cod_cuenca                             AS Cod_Cuenca,
       o.cod_subcuenca                          AS Cod_Subcuenca,
       o.cod_subsubcuenca                       AS Cod_Subsubcuenca,
       o.cod_sector_sha                         AS Cod_Sector_Sha,
       CAST(ot.primera_medicion AS date)        AS Primera_Medicion,
       CAST(ot.ultima_medicion AS date)         AS Ultima_Medicion,
       o.n_mediciones                           AS N_Reportes
FROM dw.Titular t
JOIN dw.Obra_Titular ot ON ot.rut = t.rut
JOIN api.Obra o         ON o.id_obra = ot.id_obra
WHERE LTRIM(RTRIM(t.nombre_completo)) <> N'';
GO

-- La versión anterior usaba esta vista auxiliar; ya no hace falta
DROP VIEW IF EXISTS stg_compat.v_Titular_Id;
GO

/* ---------- Mediciones_full ----------
   Una fila por medición (sin fan-out). La descarga filtra por CODIGO: el
   predicado llega a dw.Obra (UQ_Obra_Codigo) y de ahí es un seek por id_obra
   sobre la clave agrupada de dw.Medicion. /puntos/derechos filtra por
   coordenada: IX_Obra_Coord. */
CREATE OR ALTER VIEW stg_compat.Mediciones_full AS
SELECT
    o.id_med_obr                                          AS ID_MED_OBR,
    m.id_informante                                       AS ID_INFORMANTE,
    o.cod_region                                          AS REGION,
    o.cod_provincia                                       AS PROVINCIA,
    o.cod_comuna                                          AS COMUNA,
    o.utm_norte                                           AS UTM_NORTE,
    o.utm_este                                            AS UTM_ESTE,
    CAST(o.huso_resuelto AS int)                          AS HUSO,
    CAST(o.codigo AS varchar(200))                        AS CODIGO,
    o.naturaleza                                          AS NATURALEZA,
    o.cod_cuenca                                          AS COD_CUENCA,
    CAST(ao.nom_cuenca AS varchar(300))                   AS NOM_CUENCA,
    ao.cod_acuifero                                       AS COD_ACUIFERO,
    CAST(ao.nom_acuifero AS varchar(300))                 AS NOM_ACUIFERO,
    CAST(ao.sector_sha AS varchar(500))                   AS SECTOR_SHA,
    o.cod_subcuenca                                       AS COD_SUBCUENCA,
    CAST(ao.nom_subcuenca AS varchar(300))                AS NOM_SUBCUENCA,
    o.cod_subsubcuenca                                    AS COD_SUBSUBCUENCA,
    CAST(ao.nom_subsubcuenca AS varchar(300))             AS NOM_SUBSUBCUENCA,
    o.cod_fuente_superficial                              AS COD_FUENTE_SUPERFICIAL,
    CAST(ao.nom_fuente_superficial AS varchar(500))       AS NOM_FUENTE_SUPERFICIAL,
    CAST(o.nombre_fuente AS varchar(500))                 AS NOMBRE_FUENTE,
    CAST(o.nombre_canal AS varchar(500))                  AS NOMBRE_CANAL,
    o.apr                                                 AS APR,
    o.puntoalt                                            AS PUNTOALT,
    CAST(o.tipo_bocatoma AS varchar(300))                 AS TIPO_BOCATOMA,
    o.descarga_cauce_natural                              AS DESCARGA_CAUCE_NATURAL,
    o.habilitada                                          AS HABILITADA,
    CAST(o.motivo_deshabilitada AS varchar(2000))         AS MOTIVO_DESHABILITADA,
    CAST(o.motivo_otra AS varchar(2000))                  AS MOTIVO_OTRA,
    o.estado_obra                                         AS ESTADO_OBRA,
    CAST(o.motivo_cambio_estado AS varchar(2000))         AS MOTIVO_CAMBIO_ESTADO,
    CAST(o.fecha_cambio_estado AS datetime2(7))           AS FECHA_CAMBIO_ESTADO,
    CAST(o.nombre_obra AS varchar(500))                   AS NOMBRE_OBRA,
    o.tipo_obra                                           AS TIPO_OBRA,
    o.cod_sector_sha                                      AS COD_SECTOR_SHA,
    ip.tipo_informante                                    AS TIP_INF,
    CAST(ip.nombres AS varchar(300))                      AS NOMB_INF,
    CAST(ip.apellido_paterno AS varchar(300))             AS A_PAT_INF,
    CAST(ip.apellido_materno AS varchar(300))             AS A_MAT_INF,
    m.id_informante                                       AS INF,
    t.tipo_usuario                                        AS TIP_USU,
    CAST(t.nombres AS varchar(300))                       AS NOMB_USU,
    CAST(t.apellido_paterno AS varchar(300))              AS A_PAT_USU,
    CAST(t.apellido_materno AS varchar(300))              AS A_MAT_USU,
    t.genero                                              AS GEN_USU,
    m.id_obra                                             AS ID_OBRA_CAPTACION,
    CAST(m.canal_transmision AS int)                      AS CANAL_TRANSMISION,
    CAST(m.fecha_medicion AS datetime2(7))                AS FECHA_MEDICION,
    CAST(m.fecha_origen AS datetime2(7))                  AS FECHA_ORIGEN,
    CAST(o.id_junta AS decimal(18,0))                     AS ID_JUNTA,
    o.parte_junta                                         AS PARTE_JUNTA,
    o.representa_junta                                    AS REPRESENTA_JUNTA,
    TRY_CAST(m.caudal AS decimal(15,6))                   AS CAUDAL,
    TRY_CAST(m.altura_limnimetrica AS decimal(15,6))      AS ALTURA_LIMNIMETRICA,
    TRY_CAST(m.totalizador AS bigint)                     AS TOTALIZADOR,
    TRY_CAST(m.nivel_freatico AS decimal(15,6))           AS NIVEL_FREATICO,
    CAST(ip.nombre_completo AS varchar(900))              AS NOMBRE_COMPLETO_INFORMANTE,
    CAST(ao.titular_principal AS varchar(900))            AS NOMBRE_COMPLETO_USUARIO,
    ao.tipo_derecho                                       AS TIPO_DERECHO,
    TRY_CAST(ao.caudal_enero AS decimal(15,6))            AS CAUDAL_ENERO,
    TRY_CAST(ao.caudal_febrero AS decimal(15,6))          AS CAUDAL_FEBRERO,
    TRY_CAST(ao.caudal_marzo AS decimal(15,6))            AS CAUDAL_MARZO,
    TRY_CAST(ao.caudal_abril AS decimal(15,6))            AS CAUDAL_ABRIL,
    TRY_CAST(ao.caudal_mayo AS decimal(15,6))             AS CAUDAL_MAYO,
    TRY_CAST(ao.caudal_junio AS decimal(15,6))            AS CAUDAL_JUNIO,
    TRY_CAST(ao.caudal_julio AS decimal(15,6))            AS CAUDAL_JULIO,
    TRY_CAST(ao.caudal_agosto AS decimal(15,6))           AS CAUDAL_AGOSTO,
    TRY_CAST(ao.caudal_septiembre AS decimal(15,6))       AS CAUDAL_SEPTIEMBRE,
    TRY_CAST(ao.caudal_octubre AS decimal(15,6))          AS CAUDAL_OCTUBRE,
    TRY_CAST(ao.caudal_noviembre AS decimal(15,6))        AS CAUDAL_NOVIEMBRE,
    TRY_CAST(ao.caudal_diciembre AS decimal(15,6))        AS CAUDAL_DICIEMBRE,
    TRY_CAST(ao.volumen_anual AS bigint)                  AS VOLUMEN_ANUAL
FROM dw.Medicion m
JOIN dw.Obra o                    ON o.id_obra = m.id_obra
LEFT JOIN api.Obra ao             ON ao.id_obra = m.id_obra
LEFT JOIN dw.Titular t            ON t.rut = ao.rut_titular_principal
LEFT JOIN dw.Informante_Persona ip ON ip.id_informante = m.id_informante;
GO

/* ---------- Verificación: columnas y tipos idénticos a las tablas reales ----------
   Debe devolver 0 filas. Cada fila es una columna que falta, sobra o cambió
   de posición o de tipo. (Datos, Rows_Rechazados y Test no se replican: la
   API no las lee.) */
WITH real AS (
    SELECT t.name AS objeto, c.column_id, c.name AS columna, TYPE_NAME(c.user_type_id) AS tipo,
           c.max_length, c.precision, c.scale
    FROM sys.tables t JOIN sys.columns c ON c.object_id = t.object_id
    WHERE t.schema_id = SCHEMA_ID('dw')
      AND t.name IN ('Puntos_Mapa','Series_Tiempo','Cuenca_Stats','Filtros_Reactivos_Stats',
                     'Cuencas_Regiones','Informante','Usuario','Usuario_Obra','Mediciones_full')
),
compat AS (
    SELECT v.name AS objeto, c.column_id, c.name AS columna, TYPE_NAME(c.user_type_id) AS tipo,
           c.max_length, c.precision, c.scale
    FROM sys.views v JOIN sys.columns c ON c.object_id = v.object_id
    WHERE v.schema_id = SCHEMA_ID('stg_compat')
)
SELECT 'solo en la tabla real' AS diferencia, * FROM (SELECT * FROM real EXCEPT SELECT * FROM compat) a
UNION ALL
SELECT 'solo en la vista', * FROM (SELECT * FROM compat EXCEPT SELECT * FROM real) b
ORDER BY objeto, column_id, diferencia;
