"""Ejecutar junto a main.py con Python 3.12. Solo para SQL Server en este PC."""
import argparse
from contextlib import closing
import os
import re
import sys
import pyodbc
import uvicorn


# Compatibilidad local con WEB-05. Los identificadores proceden de constantes.
METRICAS = {
    'caudal': ('CaudalLs', 'caudal'),
    'altura': ('AlturaLimnimetricaCm', 'altura_limnimetrica'),
    'nivel': ('NivelFreaticoM', 'nivel_freatico'),
}
# Reglas del proyecto en modelo/01_control y 05_procedimientos.
# Se conserva cada fila, incluido un cero real. La naturaleza procede de
# la última versión que expone WEB05. Para tipos desconocidos no se infiere un tope.
FUENTE = """ FROM (
 SELECT m.IdObra,m.FechaHoraMedicion,m.AlturaLimnimetricaCm,m.NivelFreaticoM,
        m.TotalizadorM3,m.CaudalLs AS caudal_original,
        CASE WHEN m.CaudalLs < 0
               OR (o.naturaleza = 1 AND m.CaudalLs > 200)
               OR (o.naturaleza = 2 AND m.CaudalLs > 1000000)
             THEN NULL ELSE m.CaudalLs END AS CaudalLs
 FROM mee.Medicion AS m JOIN api.Obra AS o ON o.id_obra=m.IdObra
 WHERE m.IdObra = ?
) AS depurada """

def _sql_estadisticas():
    campos = ['COUNT_BIG(caudal_original) AS n_original', 'SUM(CAST(CaudalLs AS float)) AS suma_valida']
    for p, (col, _) in METRICAS.items():
        for nombre, funcion in [('n','COUNT_BIG'), ('media','AVG'), ('min','MIN'),
                                ('max','MAX'), ('desv','STDEV')]:
            campos.append(f'{funcion}(CAST({col} AS float)) AS {p}_{nombre}')
        for nombre, funcion in [('inicio','MIN'), ('fin','MAX')]:
            campos.append(f'CAST({funcion}(CASE WHEN {col} IS NOT NULL THEN FechaHoraMedicion END) AS date) AS {p}_{nombre}')
    return 'SELECT ' + ', '.join(campos) + FUENTE


def _sql_diario():
    campos = ['IdObra AS id_obra', 'CAST(FechaHoraMedicion AS date) AS fecha',
              'MAX(TotalizadorM3) AS totalizador_max']
    for p, (col, _) in METRICAS.items():
        campos.extend([f'COUNT_BIG({col}) AS {p}_n',
                       f'SUM(CAST({col} AS float)) AS {p}_suma'])
    return ('(SELECT ' + ', '.join(campos) +
            FUENTE + ' WHERE FechaHoraMedicion IS NOT NULL'
            ' GROUP BY IdObra, CAST(FechaHoraMedicion AS date)) AS dias_mee')


def adaptar(main):
    from api.routers import puntos_de_medicion as puntos, series_temporales as series
    from utils.obra_punto import obra_del_punto
    from utils.helpers import safe_round
    consulta = main.db.execute_query

    async def estadisticas(utm_norte, utm_este, codigo_obra=None):
        from fastapi import HTTPException
        respuesta = dict(utm_norte=utm_norte, utm_este=utm_este)
        try:
            obra = await obra_del_punto(consulta, utm_norte, utm_este, codigo_obra)
        except HTTPException as exc:
            if exc.status_code == 404 and not codigo_obra:
                return respuesta
            raise
        respuesta['codigo_obra'] = obra['codigo']
        fila = (await consulta(_sql_estadisticas(), [obra['id_obra']]))[0]
        respuesta['control_caudal'] = {
            'originales': fila['n_original'], 'validos': fila['caudal_n'],
            'excluidos': fila['n_original'] - fila['caudal_n']
        }
        for p, (_, clave) in METRICAS.items():
            if not fila[p+'_n']:
                continue
            respuesta[clave] = {
                'total_registros': fila[p+'_n'],
                'promedio': safe_round(fila[p+'_media']),
                'minimo': safe_round(fila[p+'_min']),
                'maximo': safe_round(fila[p+'_max']),
                'desviacion_estandar': safe_round(fila[p+'_desv']),
                'primera_fecha': str(fila[p+'_inicio']) if fila[p+'_inicio'] else None,
                'ultima_fecha': str(fila[p+'_fin']) if fila[p+'_fin'] else None,
            }
        return respuesta

    async def consulta_series(query, params=None, *args, **kwargs):
        # Solo las consultas por obra del router incluido en revision_plataforma.
        origen = 'FROM api.Obra_Dia'
        if origen in query:
            if not params or query.count(origen) != 1 or 'WHERE id_obra = ?' not in query:
                raise RuntimeError('Revisar la versión de series_temporales.py')
            query = query.replace(origen, 'FROM ' + _sql_diario())
            params = [params[0], *params]
        return await consulta(query, params, *args, **kwargs)

    async def detalle_obra(*args, **kwargs):
        # Unificar la ficha emergente con el panel. Copia para no alterar la caché.
        obra = dict(await obra_del_punto(*args, **kwargs))
        if 'caudal_n' in obra:
            fila = (await consulta(_sql_estadisticas(), [obra['id_obra']]))[0]
            obra.update(caudal_n=fila['caudal_n'], caudal_suma=fila['suma_valida'])
        return obra

    puntos.obra_del_punto = detalle_obra
    puntos._estadisticas_punto = estadisticas
    series.execute_query = consulta_series
    print('WEB08B activo: caudal filtrado por naturaleza en ficha, estadísticas individuales y series diarias desde mee.Medicion.')


# WEB09: los campos normalizados quedan separados de las cifras de origen.
SQL_DERECHOS = """
WITH actual AS (
 SELECT TOP (1) IdObraVersion,NumeroVersion FROM mee.ObraVersion
 WHERE IdObra=? ORDER BY NumeroVersion DESC,IdObraVersion DESC
)
SELECT v.NumeroVersion AS version_obra, d.IdDerechoDeclarado AS declaracion,
 d.CodigoTipoDerechoOrigen AS tipo_origen,d.TipoDerecho AS tipo_normalizado,
 d.VolumenAnualOrigen AS volumen_origen,d.VolumenAnualM3 AS volumen_m3,
 m.Mes AS mes,m.CaudalOrigen AS caudal_origen,m.CaudalLs AS caudal_ls
FROM actual v JOIN mee.DerechoDeclarado d ON d.IdObraVersion=v.IdObraVersion
LEFT JOIN mee.DerechoDeclaradoMes m ON m.IdDerechoDeclarado=d.IdDerechoDeclarado
ORDER BY d.IdDerechoDeclarado,m.Mes
"""
MESES09 = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split()

def armar_derechos(obra, filas):
    grupos = {}
    vistos = set()
    for r in filas:
        clave = r['declaracion']
        if clave not in grupos:
            grupos[clave] = {k:r[k] for k in ('declaracion','version_obra','tipo_origen',
                'tipo_normalizado','volumen_origen','volumen_m3')}
            grupos[clave].update(mensual_origen=dict.fromkeys(MESES09), mensual_ls=dict.fromkeys(MESES09))
        mes = r['mes']
        if mes is None:
            continue
        if not 1 <= mes <= 12 or (clave, mes) in vistos:
            raise ValueError('Mes inválido o repetido en el extracto')
        vistos.add((clave,mes))
        for dst,src in [('mensual_origen','caudal_origen'),('mensual_ls','caudal_ls')]:
            grupos[clave][dst][MESES09[mes-1]]=r[src]
    datos = list(grupos.values())
    uno = datos[0] if len(datos)==1 else {}
    tipo = uno.get('tipo_normalizado')
    codigo = uno.get('tipo_origen')
    etiqueta = str(tipo) if tipo else ('Código de origen '+str(codigo)+' (sin homologar)' if codigo is not None else 'No informado')
    if len(datos)>1: etiqueta='Varias declaraciones'
    mensual = uno.get('mensual_ls',dict.fromkeys(MESES09))
    return dict(codigo_obra=obra['codigo'], id_obra=obra['id_obra'], usuario_obra=None,
        tipo_derecho={'consuntivo':1,'no consuntivo':2}.get(str(tipo).strip().lower()),
        tipo_derecho_label=etiqueta,volumen_anual=uno.get('volumen_m3'),
        caudal_mensual=mensual,catalogo=None,
        caudal_autorizado=dict(fuente='extracto' if any(v is not None for v in mensual.values()) else None,
                               mensual_ls=mensual),
        origen_datos='api',fuente_local='mee.DerechoDeclarado',declaraciones=datos,
        estado='declarado' if datos else 'sin_declaracion')

def ficha09(d):
    from html import escape
    def fmt(x):
        if x is None: return '—'
        return escape(format(x,'.15g') if isinstance(x,float) else str(x))
    html = """<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
    <title>Derechos declarados · MEE</title><style>
    body{background:#eef5f6;color:#153650;font:16px/1.45 system-ui;margin:4vw auto;padding:0 16px;max-width:800px}
    h1{margin:4px 0}strong{color:#006b73}section{background:white;border-radius:14px;padding:20px;margin-top:18px}
    table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{padding:6px;border-bottom:1px solid #dce7eb;text-align:right}
    th:first-child,td:first-child{text-align:left}th{color:#006b73}small{color:#3a5465}</style>
    <strong>AGUAS TRANSPARENTES · EXTRACTO MEE</strong>"""
    html+=f"<h1>Obra {fmt(d['codigo_obra'])}</h1><p>Datos declarados. No acreditan una concesión. Las cifras de origen tienen unidades pendientes de validación. El guion indica ausencia de dato.</p>"
    if not d['declaraciones']: html+='<section>Sin declaración para esta versión de la obra.</section>'
    for f in d['declaraciones']:
        html+=f"""<section><strong>Declaración {fmt(f['declaracion'])} · Versión {fmt(f['version_obra'])}</strong>
        <p>Código de origen <b>{fmt(f['tipo_origen'])}</b> · Tipo homologado <b>{fmt(f['tipo_normalizado'])}</b></p>
        <p>Volumen anual de origen <b>{fmt(f['volumen_origen'])}</b> · Normalizado (m³) <b>{fmt(f['volumen_m3'])}</b></p>
        <table><tr><th>Mes</th><th>Caudal de origen</th><th>Normalizado (L/s)</th></tr>"""
        for mes in MESES09:
            html+=f"<tr><td>{mes.capitalize()}</td><td>{fmt(f['mensual_origen'][mes])}</td><td>{fmt(f['mensual_ls'][mes])}</td></tr>"
        html+='</table></section>'
    return html+'</html>'

def instalar09():
    # Configurar el router antes de que main.py lo incluya. Solo afecta este proceso.
    from api.routers import derechos
    from utils.obra_punto import obra_del_punto, LARGO_MAXIMO_CODIGO
    from fastapi import Query, HTTPException
    from fastapi.responses import HTMLResponse
    import core.database as db
    async def leer(utm_norte,utm_este,codigo_obra):
        obra=await obra_del_punto(db.execute_query,utm_norte,utm_este,codigo_obra)
        filas=await db.execute_query(SQL_DERECHOS,[obra['id_obra']])
        return armar_derechos(obra,filas)

    ruta='/puntos/derechos'
    previas=[r for r in derechos.router.routes if getattr(r,'path','')==ruta and 'GET' in r.methods]
    if len(previas)!=1:
        sys.exit('No se reconoce el router de derechos del proyecto.')
    derechos.router.routes.remove(previas[0])

    @derechos.router.get(ruta,tags=['Derechos de Agua'])
    async def derechos_mee(utm_norte:int,utm_este:int,codigo_obra:str|None=Query(None,max_length=LARGO_MAXIMO_CODIGO)):
        """Extracto MEE de la obra, sin catálogo oficial."""
        d=await leer(utm_norte,utm_este,codigo_obra)
        if not d['declaraciones']:
            raise HTTPException(404,'Sin declaración MEE para la versión consultada.')
        return d

    @derechos.router.get('/puntos/derechos/ficha',response_class=HTMLResponse,tags=['Derechos de Agua'])
    async def ficha_mee(utm_norte:int,utm_este:int,codigo_obra:str|None=Query(None,max_length=LARGO_MAXIMO_CODIGO)):
        return ficha09(await leer(utm_norte,utm_este,codigo_obra))
    print('WEB09 activo. Extracto MEE local separado del catálogo oficial.')

def diagnostico09(cur,id_obra):
    cur.execute(SQL_DERECHOS,id_obra)
    cols=[x[0] for x in cur.description]
    d=armar_derechos(dict(id_obra=id_obra,codigo='OB-0503-568'),[dict(zip(cols,r)) for r in cur.fetchall()])
    if len(d['declaraciones'])!=1:
        sys.exit('Revisar el número de declaraciones de OB-0503-568.')
    f=d['declaraciones'][0]
    valores=[id_obra,f['declaracion'],f['tipo_origen'],f['volumen_origen'],*f['mensual_origen'].values()]
    print('Obra, declaración, código, volumen y doce meses de origen:',valores)
    if valores!=[10330,10543,1,630720]+[20]*12:
        sys.exit('El extracto difiere de la captura de SSMS. Revisa si hubo una nueva carga.')
    print('WEB09: los valores de origen coinciden con SSMS.')


# WEB10. Resumen independiente para desarrollo. No reemplaza ningún objeto de WEB05.
OBRAS10 = """SELECT id_obra,utm_norte,utm_este,naturaleza,es_pozo_subterraneo,
 cod_cuenca Cod_Cuenca,nom_cuenca Nom_Cuenca,cod_subcuenca Cod_Subcuenca,
 nom_subcuenca Nom_Subcuenca,cod_subsubcuenca Cod_Subsubcuenca,
 nom_subsubcuenca Nom_Subsubcuenca,cod_region Cod_Region,
 cod_sector_sha COD_SECTOR_SHA,sector_sha SECTOR_SHA
 INTO web10.Obras FROM api.Obra
 WHERE coordenada_valida=1 AND es_pozo_subterraneo IS NOT NULL"""

DIAS10 = """SELECT m.IdObra id_obra,CAST(m.FechaHoraMedicion AS date) FECHA_MEDICION,
 COUNT_BIG(*) registros,COUNT_BIG(q) nc,SUM(q) suma,SUM(SQUARE(q)) cuadrados,
 AVG(q) CAUDAL,MIN(q) CAUDAL_MIN,MAX(q) CAUDAL_MAX,
 AVG(CAST(m.NivelFreaticoM AS float)) NIVEL_FREATICO,
 AVG(CAST(m.AlturaLimnimetricaCm AS float)) ALTURA_LIMNIMETRICA
 INTO web10.Dias
 FROM mee.Medicion m JOIN web10.Obras o ON o.id_obra=m.IdObra
 CROSS APPLY (VALUES (CASE WHEN (o.naturaleza=1 AND m.CaudalLs BETWEEN 0 AND 200)
 OR (o.naturaleza=2 AND m.CaudalLs BETWEEN 0 AND 1000000)
 THEN CAST(m.CaudalLs AS float) END)) AS x(q)
 WHERE m.FechaHoraMedicion IS NOT NULL
 GROUP BY m.IdObra,CAST(m.FechaHoraMedicion AS date)"""

PUNTOS10 = """SELECT o.*,a.registros,a.nc n_mediciones,a.suma,a.cuadrados,
 a.suma/NULLIF(a.nc,0) caudal_promedio,a.caudal_minimo,a.caudal_maximo
 INTO web10.Puntos FROM web10.Obras o JOIN
 (SELECT id_obra,SUM(registros) registros,SUM(nc) nc,SUM(suma) suma,
 SUM(cuadrados) cuadrados,MIN(CAUDAL_MIN) caudal_minimo,MAX(CAUDAL_MAX) caudal_maximo
 FROM web10.Dias GROUP BY id_obra) a ON a.id_obra=o.id_obra"""

CUENCAS10 = """CREATE VIEW web10.Cuenca_Stats AS
 WITH t AS (SELECT Cod_Cuenca,Nom_Cuenca,Cod_Subcuenca,Nom_Subcuenca,
 Cod_Subsubcuenca,Nom_Subsubcuenca,Cod_Region,
 SUM(suma) suma,SUM(cuadrados)-SQUARE(SUM(suma))/NULLIF(SUM(n_mediciones),0) m2,
 SUM(n_mediciones) n, SUM(registros) total_mediciones,
 MIN(caudal_minimo) caudal_minimo,MAX(caudal_maximo) caudal_maximo,
 COUNT(DISTINCT CONCAT(utm_norte,'-',utm_este)) total_puntos_unicos
 FROM web10.Puntos GROUP BY Cod_Cuenca,Nom_Cuenca,Cod_Subcuenca,Nom_Subcuenca,
 Cod_Subsubcuenca,Nom_Subsubcuenca,Cod_Region)
 SELECT t.*,suma/NULLIF(n,0) caudal_promedio,
 CASE WHEN n>1 THEN SQRT((CASE WHEN m2<0 THEN 0.0 ELSE m2 END)/NULLIF(n-1,0)) END
 AS caudal_desviacion_estandar FROM t"""

USUARIOS10 = """WITH v AS (SELECT IdObra,IdObraVersion,
 ROW_NUMBER() OVER(PARTITION BY IdObra ORDER BY NumeroVersion DESC,IdObraVersion DESC) rn
 FROM mee.ObraVersion), asociados AS (
 SELECT DISTINCT u.IdUsuario,p.id_obra,p.registros
 FROM web10.Puntos p JOIN v ON v.IdObra=p.id_obra AND v.rn=1
 JOIN mee.ObraUsuario u ON u.IdObraVersion=v.IdObraVersion
 WHERE p.{columna} = ? AND u.IdUsuario IS NOT NULL),
 t AS (SELECT IdUsuario,COUNT(*) obras,SUM(registros) reportes
 FROM asociados GROUP BY IdUsuario)
 SELECT TOP {tope} CONCAT('Usuario local ',IdUsuario) nombre,obras,reportes
 FROM t ORDER BY obras DESC,reportes DESC,IdUsuario"""

def preparar10(cn):
    cn.autocommit=False
    c=cn.cursor()
    try:
        c.execute("SET XACT_ABORT ON; SET NOCOUNT ON;")
        if c.execute("SELECT SCHEMA_ID('web10')").fetchone()[0] is not None:
            sys.exit("El esquema web10 ya existe. No se reemplazó. Prueba --diagnostico.")
        c.execute("SELECT TOP (0) IdUsuario,IdObraVersion FROM mee.ObraUsuario")
        c.execute("CREATE SCHEMA web10")
        print("1/3 Seleccionando obras cartografiables...")
        c.execute(OBRAS10)
        c.execute("CREATE UNIQUE CLUSTERED INDEX obra ON web10.Obras(id_obra)")
        print("2/3 Resumiendo mee.Medicion por obra y día. Puede tardar varios minutos...",flush=True)
        c.execute(DIAS10)
        c.execute("CREATE UNIQUE CLUSTERED INDEX dia ON web10.Dias(id_obra,FECHA_MEDICION)")
        print("3/3 Calculando estadísticas territoriales...")
        c.execute(PUNTOS10)
        c.execute(CUENCAS10)
        verificar10(c)
        cn.commit()
        print("WEB10 preparado. Inicia sin --preparar.")
    except BaseException:
        cn.rollback()
        raise
    finally:
        c.close()
        cn.autocommit=True

def verificar10(c):
    if not c.execute("SELECT OBJECT_ID('web10.Puntos','U')").fetchone()[0]:
        sys.exit("Falta el resumen WEB10. Ejecuta primero con --preparar.")
    for col,codigo in [('Cod_Cuenca',54),('COD_SECTOR_SHA',376)]:
        fila=c.execute(f"""SELECT COUNT(*),SUM(n_mediciones),MIN(caudal_minimo),
        MAX(caudal_maximo) FROM web10.Puntos WHERE {col}=?""",codigo).fetchone()
        print(col,codigo,"| obras, caudales válidos, mínimo, máximo:",list(fila))
        c.execute(USUARIOS10.format(columna=col,tope=5),codigo)
        print("Usuarios asociados (máx. 5):",len(c.fetchall()))
    c.execute("SELECT TOP 1 caudal_promedio FROM web10.Cuenca_Stats").fetchall()
    r=c.execute("SELECT registros,n_mediciones,ROUND(caudal_promedio,2),caudal_maximo FROM web10.Puntos WHERE id_obra=10330").fetchone()
    if not r:
        sys.exit("Falta la obra de control 10330. Revisa WEB05 y la carga local.")
    print("Control 10330 | filas, válidos, media, máximo:",list(r))
    if list(r)[1:] != [16118,3.77,43.75]:
        print("Aviso: los resultados difieren del extracto de referencia de WEB09.")

def adaptar10(main):
    from api.routers import cuencas_hidrograficas as ch, series_temporales as st, usuarios as us
    previa=st.execute_query
    consulta=main.db.execute_query

    async def territorios(query,params=None,*args,**kwargs):
        query=query.replace('dw.Cuenca_Stats','web10.Cuenca_Stats')
        if 'caudal_minimo' in query and 'FROM dw.Puntos_Mapa' in query:
            query=query.replace('dw.Puntos_Mapa','web10.Puntos')
            # Separar naturalezas aunque dos obras compartan coordenadas.
            if 'MAX(CAST(es_pozo_subterraneo' in query:
                query=query.replace('GROUP BY UTM_Norte, UTM_Este',
                                    'GROUP BY UTM_Norte, UTM_Este, es_pozo_subterraneo')
        return await consulta(query,params,*args,**kwargs)

    async def series(query,params=None,*args,**kwargs):
        origen='FROM dw.Series_tiempo s'
        if origen in query:
            i=query.index(origen)
            j=query.index('WHERE ',i)
            # Un promedio por obra y día. No enlazar por UTM ni por canal.
            query=(query[:i]+' FROM web10.Dias s JOIN web10.Obras p ON p.id_obra=s.id_obra '+
                   query[j:].replace('s.COD_', 'p.Cod_').replace('s.NOM_', 'p.Nom_'))
            for nivel in ('Cuenca','Subcuenca','Subsubcuenca'):
                query=query.replace('_'+nivel.upper()+' =','_'+nivel+' =')
        return await previa(query,params,*args,**kwargs)

    async def usuarios(query,params=None,*args,**kwargs):
        if 'FROM dw.Usuario_Obra' in query:
            col=re.search(r'WHERE uo\.(Cod_Cuenca|Cod_Subcuenca|Cod_Sector_Sha) = \?',query)
            limite=re.search(r'SELECT TOP (\d+)',query)
            if not col or not limite:
                raise RuntimeError("Revisar versión de usuarios.py")
            campo='COD_SECTOR_SHA' if col[1]=='Cod_Sector_Sha' else col[1]
            query=USUARIOS10.format(columna=campo,tope=int(limite[1]))
        return await consulta(query,params,*args,**kwargs)

    ch.execute_query=territorios
    st.execute_query=series
    us.execute_query=usuarios
    print("WEB10 activo: cuencas, SHAC y usuarios locales. Reportes = registros de obras asociadas.")


def iniciar():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--confiar-certificado-local", action="store_true",
                        help="Solo para un certificado local de desarrollo sin cadena de confianza.")
    parser.add_argument("--diagnostico", action="store_true", help="Probar SQL sin abrir el servidor web.")
    parser.add_argument("--preparar", action="store_true",help="Crear el resumen local web10 una vez.")
    args = parser.parse_args()
    if os.getenv("WEBSITE_INSTANCE_ID"):
        sys.exit("Este lanzador es exclusivo para desarrollo local.")
    driver = "ODBC Driver 18 for SQL Server"
    if driver not in pyodbc.drivers():
        sys.exit(f"Falta {driver} en esta instalación de Python/Windows.")
    instancia = input("Instancia local (Enter para la predeterminada, o solo el nombre, ej. SQLEXPRESS): ").strip()
    if instancia and not re.fullmatch(r"[a-zA-Z0-9_$-]+", instancia):
        sys.exit("Escribe solo la parte que sigue a la barra invertida del servidor.")
    servidor = "localhost" + ("\\" + instancia if instancia else "")
    base = input("Nombre exacto de la base de datos de pruebas: ").strip()
    if not base or any(c in base for c in ";{}\r\n"):
        sys.exit("Revisa el nombre de la base.")
    confiar = "yes" if args.confiar_certificado_local else "no"
    cadena = (f"DRIVER={{{driver}}};SERVER={servidor};DATABASE={{{base}}};"
              f"Trusted_Connection=yes;Encrypt=yes;TrustServerCertificate={confiar};")

    def conectar():
        return pyodbc.connect(cadena, timeout=8, autocommit=True)

    correcto = True
    with closing(conectar()) as cn:
        cur = cn.cursor()
        print("Conexión Windows correcta. Base:", cur.execute("SELECT DB_NAME()").fetchone()[0])
        for tabla, campos in [
            ("mee.Medicion","IdObra,FechaHoraMedicion,CaudalLs,NivelFreaticoM,AlturaLimnimetricaCm,TotalizadorM3"),
            ("api.Obra", "id_obra, naturaleza, utm_norte, utm_este, coordenada_valida"),
            ("dw.Puntos_Mapa", "UTM_Norte, UTM_Este, n_mediciones, CANAL_TRANSMISION"),
        ]:
            try:
                cur.execute(f"SELECT TOP (0) {campos} FROM {tabla}")
                print("Lectura básica correcta:", tabla)
            except pyodbc.Error as error:
                correcto = False
                print("Revisar", tabla, error)
        if not correcto:
            print("Objetos relacionados visibles:")
            for row in cur.execute("SELECT SCHEMA_NAME(schema_id), name FROM sys.objects "
                                   "WHERE name IN ('Obra','Puntos_Mapa')"):
                print(*row)
            sys.exit("Revisa esquema, columnas y permisos antes de iniciar la API.")
        if cur.execute("SELECT DB_NAME()").fetchone()[0].lower() != "gestionhidrica":
            sys.exit("WEB10 solo admite la base de pruebas GestionHidrica.")
        if args.preparar:
            preparar10(cn)
            return
        verificar10(cur)
        if args.diagnostico:
            obras = cur.execute("SELECT id_obra,naturaleza FROM api.Obra WHERE codigo=?", "OB-0503-568").fetchall()
            if len(obras) != 1 or obras[0][1] != 1:
                sys.exit("No se encontró una única obra subterránea OB-0503-568.")
            diagnostico09(cur,obras[0][0])
            cur.execute(_sql_estadisticas(),obras[0][0])
            fila = dict(zip([d[0] for d in cur.description],cur.fetchone()))
            resultado = [fila['n_original'],fila['caudal_n'],fila['n_original']-fila['caudal_n']]
            resultado += [round(fila[k],2) if fila[k] is not None else None
                          for k in ('caudal_media','caudal_max','caudal_desv')]
            print("OB-0503-568 | Originales, válidos, excluidos, promedio, máximo, desviación:",resultado)
            esperado = [16121,16118,3,3.77,43.75,8.33]
            if resultado != esperado:
                sys.exit(f"El resultado difiere de la captura. Referencia: {esperado}")
            print("Coincide con el cálculo de SSMS.")
            return
    os.environ["CORS_ALLOW_ORIGINS"] = "http://localhost:4321"
    from core.config import setup_config
    setup_config()
    instalar09()
    import main
    # Solo en este proceso. El pool y los reintentos usan la misma fábrica.
    main.db.create_db_connection = conectar
    adaptar(main)
    adaptar10(main)
    uvicorn.run(main.app, host="127.0.0.1", port=8000)


if __name__ == "__main__":
    try:
        iniciar()
    except pyodbc.Error as error:
        sys.exit(f"Error SQL local: {error}")
