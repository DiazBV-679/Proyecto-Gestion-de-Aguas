/* ===========================================================================
   dw.Usuario y dw.Usuario_Obra — la dimensión de titular que falta
   ---------------------------------------------------------------------------
   Cierra la brecha de ARCHITECTURE.md §7.2: NOMBRE_COMPLETO_USUARIO solo vive
   en dw.Mediciones_full, así que averiguar quién tiene el agua en una cuenca
   escanea 71,8 M de filas (~4 min). Por eso hoy el "Top 10 Usuarios" se
   precomputa fuera de línea con scripts/generar_top_usuarios.py y se sirve como
   JSON estático. Estas dos tablas reemplazan ese parche.

   Todo lo que sigue se midió contra la base productiva el 2026-09-11:

     71.853.778  filas en dw.Mediciones_full
          2.464  nombres de usuario distintos y no vacíos
              0  nulos          2 vacíos        142  largo máximo real

   (La medición cruda de `COUNT(DISTINCT ...)` da 2.465 porque cuenta la cadena
   vacía como un valor más. Las 2 filas con nombre vacío no entran a dw.Usuario:
   un titular sin nombre no es un titular.)
          6.226  obras con titular (de 6.227)
            192  obras con más de un titular     77  máximo de titulares en una obra

   DOS COSAS QUE HAY QUE ENTENDER ANTES DE CORRERLO
   ---------------------------------------------------------------------------
   1. **El nombre es la única clave disponible, y eso funde homónimos.**
      Buscado en las 10 tablas de la base: no hay ninguna columna identificadora
      de usuario. Para el informante existen ID_INFORMANTE e INF; para el
      titular solo están sus atributos (NOMB_USU, A_PAT_USU, A_MAT_USU, TIP_USU,
      GEN_USU) y el nombre ya concatenado. El origen sí trae identificadores
      —`RUT.USU.` y un ID de usuario— y **el ETL los descarta**. Mientras siga
      haciéndolo, dos titulares que se llamen igual son una sola fila acá.

      La collation de la base es `SQL_Latin1_General_CP1_CI_AS`, así que el
      GROUP BY también funde las variantes de mayúsculas del mismo nombre. Eso
      es deseable —es el mismo titular— y es otra diferencia con el script
      offline que esto reemplaza, que agrupaba en Python y las separaba.

      Cuando el identificador entre al warehouse, este script cambia de forma:
      la clave natural pasa a ser ese ID, el nombre queda como atributo, y
      UQ_Usuario_Nombre desaparece —porque con ID, dos titulares homónimos deben
      poder coexistir. Ver CONSULTAS-DGA.md.

   2. **La relación usuario–obra es muchos a muchos, no "el titular actual".**
      192 obras tienen más de un nombre asociado y una llega a 77. Eso no es una
      obra que cambió de dueño 77 veces: es el fan-out del registro de titulares
      que produce los 6,4 M de filas duplicadas de DISENO-DESTINO.md §2.3 —
      co-titulares, no una sucesión. Por eso dw.Usuario_Obra no tiene "vigente
      sí/no": guarda primera y última medición y el conteo, y quien consulte
      decide qué significa eso. Cualquier cosa que elija "un" titular por obra
      (como hace hoy /puntos/derechos con un TOP 1) está eligiendo arbitrario
      entre co-titulares, no leyendo el más reciente.

   Grano de las tablas:
     dw.Usuario        una fila por nombre de titular distinto      ~2.465 filas
     dw.Usuario_Obra   una fila por (titular, obra)                 ~6.500 filas

   La obra se identifica por CODIGO y no por el par UTM, a propósito: el par no
   es único (6.098 pares para 6.227 obras) y funde al menos 129 obras distintas.
   Ver ARCHITECTURE.md §2.4.

   De paso queda cerrada la duda que DISENO-DESTINO.md §2.2 dejaba abierta —«la
   unicidad está medida; lo que falta verificar es la presencia»: medido el
   2026-09-11, **CODIGO no es nulo en ninguna de las 71.853.778 filas**. Sirve
   como clave.

   Costo: una sola pasada de agregación sobre Mediciones_full. Medido en ~3,5
   min por pasada, así que contá del orden de 4-8 min en total.

   Cuándo correrlo: después de cada carga del DW, en el mismo orden que el resto
   del pipeline. Es idempotente — hace DROP y reconstruye.
   =========================================================================== */


/* ---------------------------------------------------------------------------
   1. dw.Usuario — el catálogo de titulares
   --------------------------------------------------------------------------- */

IF OBJECT_ID('dw.Usuario_Obra', 'U') IS NOT NULL EXEC('DROP TABLE dw.Usuario_Obra');
IF OBJECT_ID('dw.Usuario', 'U') IS NOT NULL EXEC('DROP TABLE dw.Usuario');

CREATE TABLE dw.Usuario (
    -- Clave sustituta. No viene del origen y no significa nada fuera de este
    -- warehouse: se regenera en cada carga, así que no se debe publicar en URLs
    -- ni guardar en sistemas externos.
    Id_Usuario   INT           NOT NULL IDENTITY(1,1),
    -- varchar(200) y no el varchar(900) del origen: el largo máximo real medido
    -- es 142. Dejar 900 hace la clave del índice único inviable (el tope es 900
    -- bytes) y no protege de nada.
    Nombre       VARCHAR(200)  NOT NULL,
    -- Desnormalizados a propósito: son el 100% de lo que consulta el Top 10, y
    -- tenerlos acá evita ir a Usuario_Obra para el caso más común.
    N_Obras      INT           NOT NULL,
    N_Reportes   BIGINT        NOT NULL,
    CONSTRAINT PK_Usuario PRIMARY KEY CLUSTERED (Id_Usuario),
    -- El nombre es la clave natural mientras no haya RUT (ver nota 1).
    CONSTRAINT UQ_Usuario_Nombre UNIQUE (Nombre)
);

INSERT INTO dw.Usuario (Nombre, N_Obras, N_Reportes)
SELECT
    -- MAX y no la expresión pelada: la base es SQL_Latin1_General_CP1_CI_AS, o
    -- sea que el GROUP BY funde "CORPORACION NACIONAL DEL COBRE DE CHILE" con
    -- "Corporacion Nacional del Cobre de Chile" —son la misma empresa, y está
    -- bien que se fundan— pero sin MAX el motor elige cuál de las dos grafías
    -- devuelve, y puede elegir distinto en cada carga. Con MAX es estable.
    MAX(LTRIM(RTRIM(NOMBRE_COMPLETO_USUARIO)))    AS Nombre,
    COUNT(DISTINCT CODIGO)                        AS N_Obras,
    COUNT_BIG(*)                                  AS N_Reportes
FROM dw.Mediciones_full
WHERE NOMBRE_COMPLETO_USUARIO IS NOT NULL
  AND LTRIM(RTRIM(NOMBRE_COMPLETO_USUARIO)) <> ''
  -- Sin CODIGO la medición no se puede atribuir a una obra, y N_Obras quedaría
  -- inflado con un grupo que no corresponde a ninguna.
  AND CODIGO IS NOT NULL
GROUP BY LTRIM(RTRIM(NOMBRE_COMPLETO_USUARIO));


/* ---------------------------------------------------------------------------
   2. dw.Usuario_Obra — la relación, con su ventana temporal
   --------------------------------------------------------------------------- */

CREATE TABLE dw.Usuario_Obra (
    Id_Usuario              INT           NOT NULL,
    -- CODIGO es la clave natural de la obra: único (6.227 valores) y legible
    -- (OB-XXXX-N). varchar(200) para calcar el origen — declararlo más corto
    -- truncaría en silencio dentro de la clave primaria.
    Codigo_Obra             VARCHAR(200)  NOT NULL,
    -- Se replican para poder ubicar la obra en el mapa sin tocar Puntos_Mapa.
    -- No son clave: el par no identifica (ver encabezado).
    -- bigint y no int: así vienen en Mediciones_full.
    UTM_Norte               BIGINT        NULL,
    UTM_Este                BIGINT        NULL,
    -- La jerarquía se copia acá para que el Top 10 por cuenca, subcuenca y SHAC
    -- salga de esta tabla —6.500 filas— y no de Mediciones_full.
    Cod_Cuenca              INT           NULL,
    Cod_Subcuenca           INT           NULL,
    Cod_Subsubcuenca        INT           NULL,
    Cod_Sector_Sha          INT           NULL,
    -- Primera y última medición en que este nombre aparece asociado a esta
    -- obra. NO significan "desde/hasta que fue titular": con co-titulares las
    -- ventanas de varios usuarios se solapan. Sirven para ordenar y para
    -- distinguir una asociación viva de una que dejó de reportar.
    Primera_Medicion        DATE          NULL,
    Ultima_Medicion         DATE          NULL,
    N_Reportes              BIGINT        NOT NULL,
    CONSTRAINT PK_Usuario_Obra PRIMARY KEY CLUSTERED (Id_Usuario, Codigo_Obra),
    CONSTRAINT FK_Usuario_Obra_Usuario FOREIGN KEY (Id_Usuario)
        REFERENCES dw.Usuario (Id_Usuario)
);

INSERT INTO dw.Usuario_Obra (
    Id_Usuario, Codigo_Obra, UTM_Norte, UTM_Este,
    Cod_Cuenca, Cod_Subcuenca, Cod_Subsubcuenca, Cod_Sector_Sha,
    Primera_Medicion, Ultima_Medicion, N_Reportes
)
SELECT
    u.Id_Usuario,
    m.CODIGO,
    -- MAX y no MIN por consistencia: si una obra trae coordenadas distintas
    -- entre filas, la elección tiene que ser determinista.
    MAX(m.UTM_NORTE),
    MAX(m.UTM_ESTE),
    MAX(m.COD_CUENCA),
    MAX(m.COD_SUBCUENCA),
    MAX(m.COD_SUBSUBCUENCA),
    MAX(m.COD_SECTOR_SHA),
    -- El filtro de año replica la regla de plausibilidad del pipeline: hay años
    -- corruptos (0, 600) en el origen y sin el corte la primera medición de
    -- media obra sale en el año 0.
    MIN(CASE WHEN YEAR(m.FECHA_MEDICION) >= 2000
             THEN CAST(m.FECHA_MEDICION AS date) END),
    MAX(CASE WHEN YEAR(m.FECHA_MEDICION) >= 2000
             THEN CAST(m.FECHA_MEDICION AS date) END),
    COUNT_BIG(*)
FROM dw.Mediciones_full m
INNER JOIN dw.Usuario u
    ON u.Nombre = LTRIM(RTRIM(m.NOMBRE_COMPLETO_USUARIO))
WHERE m.CODIGO IS NOT NULL
GROUP BY u.Id_Usuario, m.CODIGO;


/* ---------------------------------------------------------------------------
   3. Índices de lectura
   ---------------------------------------------------------------------------
   El pipeline hace DROP TABLE en cada carga, así que estos índices se van con
   la tabla y este archivo los repone. Misma trampa que sql/indicesv3.sql.
   --------------------------------------------------------------------------- */

-- El Top 10 de usuarios por nivel: filtra por un código de la jerarquía y
-- ordena por obras. El INCLUDE evita ir a la tabla base.
CREATE NONCLUSTERED INDEX IX_Usuario_Obra_Cuenca
    ON dw.Usuario_Obra (Cod_Cuenca)
    INCLUDE (Id_Usuario, Codigo_Obra, N_Reportes);

CREATE NONCLUSTERED INDEX IX_Usuario_Obra_Subcuenca
    ON dw.Usuario_Obra (Cod_Subcuenca)
    INCLUDE (Id_Usuario, Codigo_Obra, N_Reportes);

CREATE NONCLUSTERED INDEX IX_Usuario_Obra_Sector_Sha
    ON dw.Usuario_Obra (Cod_Sector_Sha)
    INCLUDE (Id_Usuario, Codigo_Obra, N_Reportes);

-- El camino inverso: qué titulares tiene una obra. Lo necesita el panel del
-- punto, que hoy resuelve esto con un TOP 1 sobre Mediciones_full.
CREATE NONCLUSTERED INDEX IX_Usuario_Obra_Codigo
    ON dw.Usuario_Obra (Codigo_Obra)
    INCLUDE (Id_Usuario, Ultima_Medicion, N_Reportes);


/* ---------------------------------------------------------------------------
   4. Verificación — correr y comparar contra los valores medidos
   --------------------------------------------------------------------------- */

SELECT 'dw.Usuario'      AS tabla, COUNT(*) AS filas,       2464 AS esperado_2026_09_11 FROM dw.Usuario
UNION ALL
SELECT 'dw.Usuario_Obra', COUNT(*),                         NULL FROM dw.Usuario_Obra
UNION ALL
SELECT 'obras distintas', COUNT(DISTINCT Codigo_Obra),      6226 FROM dw.Usuario_Obra
UNION ALL
SELECT 'obras con >1 titular', COUNT(*),                     192
FROM (SELECT Codigo_Obra FROM dw.Usuario_Obra
      GROUP BY Codigo_Obra HAVING COUNT(*) > 1) t;

-- N_Obras de dw.Usuario tiene que cuadrar con el conteo real en Usuario_Obra.
-- Si esto devuelve filas, los dos INSERT vieron datos distintos.
SELECT u.Id_Usuario, u.Nombre, u.N_Obras, COUNT(uo.Codigo_Obra) AS n_obras_real
FROM dw.Usuario u
LEFT JOIN dw.Usuario_Obra uo ON uo.Id_Usuario = u.Id_Usuario
GROUP BY u.Id_Usuario, u.Nombre, u.N_Obras
HAVING u.N_Obras <> COUNT(uo.Codigo_Obra);
