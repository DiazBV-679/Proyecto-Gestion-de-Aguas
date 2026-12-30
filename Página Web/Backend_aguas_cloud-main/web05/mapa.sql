-- Ejecutar mediante mapa.py. #zonas y la transacción pertenecen al lanzador.
IF DB_NAME() <> 'GestionHidrica' OR OBJECT_ID('tempdb..#zonas') IS NULL
 THROW 51000,'Ejecuta mapa.py en GestionHidrica.',1;
IF SCHEMA_ID('web05') IS NOT NULL OR OBJECT_ID('api.Obra') IS NOT NULL OR OBJECT_ID('api.Obra_Canal') IS NOT NULL
 OR OBJECT_ID('api.v_Obra_Derecho') IS NOT NULL OR OBJECT_ID('dw.Puntos_Mapa') IS NOT NULL
 OR OBJECT_ID('dw.Cuencas_Regiones') IS NOT NULL OR OBJECT_ID('dw.Filtros_Reactivos_Stats') IS NOT NULL
 THROW 51001,'Instalación previa u objetos en conflicto. No se reemplazará nada.',1;
EXEC('CREATE SCHEMA web05 AUTHORIZATION dbo');
IF SCHEMA_ID('api') IS NULL EXEC('CREATE SCHEMA api AUTHORIZATION dbo');
IF SCHEMA_ID('dw') IS NULL EXEC('CREATE SCHEMA dw AUTHORIZATION dbo');
GO
SELECT * INTO web05.Zona FROM #zonas;
CREATE UNIQUE CLUSTERED INDEX ix_zona ON web05.Zona(obra);
-- Resumen físico de desarrollo. No aplicar como estadística oficial de calidad.
SELECT IdObra,TRY_CONVERT(int,NULLIF(LTRIM(RTRIM(CanalTransmision)),'')) canal,
 COUNT_BIG(*) n, COUNT_BIG(CaudalLs) nc, SUM(CONVERT(float,CaudalLs)) suma,
 COUNT_BIG(AlturaLimnimetricaCm) na, COUNT_BIG(NivelFreaticoM) nn,
 MIN(FechaHoraMedicion) primera, MAX(FechaHoraMedicion) ultima
INTO web05.Resumen FROM mee.Medicion
GROUP BY IdObra,TRY_CONVERT(int,NULLIF(LTRIM(RTRIM(CanalTransmision)),''));
CREATE CLUSTERED INDEX ix_resumen ON web05.Resumen(IdObra);
GO
CREATE VIEW api.Obra_Canal AS /* WEB05_LOCAL_20261227 */
SELECT IdObra id_obra,canal canal_transmision,n n_mediciones FROM web05.Resumen;
GO
CREATE VIEW api.Obra AS /* WEB05_LOCAL_20261227 */
WITH v AS (SELECT *,ROW_NUMBER() OVER(PARTITION BY IdObra ORDER BY NumeroVersion DESC,IdObraVersion DESC) rn FROM mee.ObraVersion),
m AS (SELECT IdObra,SUM(n) n,SUM(nc) nc,SUM(suma) suma,SUM(na) na,SUM(nn) nn,MIN(primera) primera,MAX(ultima) ultima FROM web05.Resumen GROUP BY IdObra),
d AS (SELECT IdObraVersion,COUNT_BIG(*) n,CASE WHEN COUNT(DISTINCT CodigoTipoDerechoOrigen)=1 THEN MAX(TRY_CONVERT(int,CodigoTipoDerechoOrigen)) END tipo FROM mee.DerechoDeclarado GROUP BY IdObraVersion),
j AS (SELECT oj.IdObraVersion,CASE WHEN COUNT(DISTINCT oj.IdJunta)=1 THEN MAX(TRY_CONVERT(bigint,a.IdJuntaOrigen)) END idj,
 MAX(CONVERT(int,ParteJunta)) parte,MAX(CONVERT(int,RepresentaJunta)) representa
 FROM mee.ObraJunta oj JOIN actor.Junta a ON a.IdJunta=oj.IdJunta GROUP BY oj.IdObraVersion)
SELECT o.IdObra id_obra,o.IdMedObr id_med_obr,v.Codigo codigo,v.NombreObra nombre_obra,TRY_CONVERT(int,v.TipoObra) tipo_obra,
 TRY_CONVERT(int,v.Naturaleza) naturaleza,CAST(CASE v.Naturaleza WHEN '1' THEN 1 WHEN '2' THEN 0 END AS bit) es_pozo_subterraneo,
 z.este utm_este,z.norte utm_norte,z.zona huso_resuelto,
 CAST(CASE WHEN z.zona IS NOT NULL THEN 1 ELSE 0 END AS bit) coordenada_valida,
 v.CodigoRegionOrigen cod_region,v.CodigoProvinciaOrigen cod_provincia,v.CodigoComunaOrigen cod_comuna,
 COALESCE(v.CodigoCuencaOrigen,TRY_CONVERT(int,c.CodigoCuenca)) cod_cuenca,c.NombreCuenca nom_cuenca,
 COALESCE(v.CodigoSubcuencaOrigen,TRY_CONVERT(int,s.CodigoSubcuenca)) cod_subcuenca,s.NombreSubcuenca nom_subcuenca,
 COALESCE(v.CodigoSubsubcuencaOrigen,TRY_CONVERT(int,t.CodigoSubsubcuenca)) cod_subsubcuenca,t.NombreSubsubcuenca nom_subsubcuenca,
 v.CodigoSectorSHAOrigen cod_sector_sha,h.NombreSectorSHA sector_sha,q.NombreAcuifero nom_acuifero,
 f.NombreFuenteSuperficial nom_fuente_superficial,v.NombreFuente nombre_fuente,
 j.idj id_junta,CAST(NULL AS nvarchar(200)) nombre_junta,j.parte parte_junta,j.representa representa_junta,
 v.Apr apr,v.ExtraeCanal extrae_canal,v.NombreCanal nombre_canal,v.Habilitada habilitada,TRY_CONVERT(int,v.EstadoObra) estado_obra,
 CAST(NULL AS int) n_titulares,CAST(NULL AS nvarchar(20)) rut_titular_principal,CAST(NULL AS nvarchar(100)) titular_principal,
 d.tipo tipo_derecho,COALESCE(d.n,0) n_derechos,COALESCE(m.n,0) n_mediciones,m.nc caudal_n,m.suma caudal_suma,
 m.na altura_n,m.nn nivel_n,m.primera primera_medicion,m.ultima ultima_medicion
FROM mee.Obra o JOIN v ON v.IdObra=o.IdObra AND v.rn=1
LEFT JOIN web05.Zona z ON z.obra=v.IdObra AND z.version_id=v.IdObraVersion AND z.este=v.UtmEste AND z.norte=v.UtmNorte
LEFT JOIN geo.Cuenca c ON c.IdCuenca=v.IdCuenca
LEFT JOIN geo.Subcuenca s ON s.IdSubcuenca=v.IdSubcuenca
LEFT JOIN geo.Subsubcuenca t ON t.IdSubsubcuenca=v.IdSubsubcuenca
LEFT JOIN geo.SectorSHA h ON h.IdSectorSHA=v.IdSectorSHA
LEFT JOIN geo.Acuifero q ON q.IdAcuifero=v.IdAcuifero
LEFT JOIN geo.FuenteSuperficial f ON f.IdFuenteSuperficial=v.IdFuenteSuperficial
LEFT JOIN j ON j.IdObraVersion=v.IdObraVersion LEFT JOIN d ON d.IdObraVersion=v.IdObraVersion LEFT JOIN m ON m.IdObra=o.IdObra;
GO
CREATE VIEW api.v_Obra_Derecho AS /* WEB05_LOCAL_20261227 */
-- Solo para el listado de ejercicios del popup. El inventario no incluye ejercicio.
SELECT v.IdObra id_obra,CAST(NULL AS nvarchar(100)) ejercicio FROM mee.DerechoDeclarado d
JOIN mee.ObraVersion v ON v.IdObraVersion=d.IdObraVersion;
GO
CREATE VIEW dw.Cuencas_Regiones AS /* WEB05_LOCAL_20261227 */
SELECT DISTINCT cod_cuenca Cod_Cuenca,nom_cuenca Nom_Cuenca,cod_subcuenca Cod_Subcuenca,
 nom_subcuenca Nom_Subcuenca,cod_subsubcuenca Cod_Subsubcuenca,nom_subsubcuenca Nom_Subsubcuenca,cod_region Cod_Region
FROM api.Obra WHERE cod_cuenca IS NOT NULL;
GO
CREATE VIEW dw.Puntos_Mapa AS /* WEB05_LOCAL_20261227 */
SELECT o.utm_norte UTM_Norte,o.utm_este UTM_Este,o.huso_resuelto Huso,o.cod_region Region,
 o.cod_provincia Provincia,o.cod_comuna Comuna,o.cod_cuenca Cod_Cuenca,o.cod_subcuenca Cod_Subcuenca,
 o.cod_subsubcuenca Cod_Subsubcuenca,o.nom_cuenca Nom_Cuenca,o.nom_subcuenca Nom_Subcuenca,
 o.nom_subsubcuenca Nom_Subsubcuenca,o.caudal_suma/NULLIF(o.caudal_n,0) caudal_promedio,
 c.n_mediciones,o.codigo,o.es_pozo_subterraneo,o.cod_sector_sha COD_SECTOR_SHA,o.sector_sha SECTOR_SHA,
 o.apr APR,o.id_junta ID_JUNTA,o.parte_junta PARTE_JUNTA,o.representa_junta REPRESENTA_JUNTA,
 c.canal_transmision CANAL_TRANSMISION,o.tipo_derecho TIPO_DERECHO
FROM api.Obra o JOIN api.Obra_Canal c ON o.id_obra=c.id_obra
WHERE o.coordenada_valida=1 AND o.es_pozo_subterraneo IS NOT NULL;
GO
CREATE VIEW dw.Filtros_Reactivos_Stats AS /* WEB05_LOCAL_20261227 */
SELECT CASE WHEN GROUPING(nom_cuenca)=1 THEN 'global' WHEN GROUPING(nom_subcuenca)=1 THEN 'cuenca' ELSE 'subcuenca' END nivel,
 nom_cuenca,nom_subcuenca,MIN(prom) avgMin,MAX(prom) avgMax,COUNT_BIG(*) total_puntos
FROM (SELECT nom_cuenca,nom_subcuenca,utm_norte,utm_este,AVG(caudal_suma/NULLIF(caudal_n,0)) prom
 FROM api.Obra WHERE coordenada_valida=1 AND n_mediciones>0 GROUP BY nom_cuenca,nom_subcuenca,utm_norte,utm_este) p
GROUP BY GROUPING SETS ((),(nom_cuenca),(nom_cuenca,nom_subcuenca));
