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

def auditoria11(cur):
    """Lectura local. Umbral exploratorio, sin aplicar exclusiones a la API."""
    def tabla(sql):
        cur.execute(sql)
        print(" | ".join(d[0] for d in cur.description))
        for row in cur.fetchall():
            print(" | ".join('ND' if v is None else str(round(v,3)) if isinstance(v,float) else str(v) for v in row))

    print("Aconcagua 54. Naturaleza 1 subterránea, 2 superficial.")
    tabla("""SELECT naturaleza,COUNT(*) obras_con_mediciones,
        COUNT(DISTINCT CASE WHEN n_mediciones>0 THEN id_obra END) obras_con_caudal,
        COUNT(DISTINCT CASE WHEN n_mediciones>0 THEN CONCAT(utm_norte,'-',utm_este) END) pares_utm,
        SUM(n_mediciones) validos,SUM(caudal_promedio) suma_medias,
        AVG(caudal_promedio) media_obras, STDEV(caudal_promedio) desv_entre_obras
        FROM web10.Puntos WHERE Cod_Cuenca=54 GROUP BY naturaleza ORDER BY naturaleza""")
    print("Días con máximos superficiales >=100000 L/s en varias obras")
    tabla("""SELECT TOP (10) d.FECHA_MEDICION,COUNT(DISTINCT d.id_obra) obras,
        MAX(d.CAUDAL_MAX) maximo
        FROM web10.Dias d JOIN web10.Obras o ON o.id_obra=d.id_obra
        WHERE o.Cod_Cuenca=54 AND o.naturaleza=2 AND d.CAUDAL_MAX>=100000
        GROUP BY d.FECHA_MEDICION HAVING COUNT(DISTINCT d.id_obra)>1
        ORDER BY obras DESC,d.FECHA_MEDICION""")
    print("Sensibilidad por obra. Solo para explorar el efecto de retirar lecturas >=100000 L/s.")
    print("Si 'control' indica REVISAR, comprobar si hubo una nueva carga.")
    tabla("""WITH x AS (
        SELECT m.IdObra,COUNT_BIG(*) n,
        SUM(CASE WHEN m.CaudalLs>=100000 THEN 1 ELSE 0 END) altas,
        COUNT(DISTINCT CASE WHEN m.CaudalLs>=100000 THEN CAST(m.FechaHoraMedicion AS date) END) dias,
        AVG(CAST(m.CaudalLs AS float)) media,
        AVG(CASE WHEN m.CaudalLs<100000 THEN CAST(m.CaudalLs AS float) END) simulada
        FROM mee.Medicion m JOIN web10.Puntos p ON p.id_obra=m.IdObra
        WHERE p.Cod_Cuenca=54 AND p.naturaleza=2 AND p.caudal_maximo>=100000
        AND m.FechaHoraMedicion IS NOT NULL AND m.CaudalLs BETWEEN 0 AND 1000000
        GROUP BY m.IdObra)
        SELECT o.codigo,x.n,x.altas,x.dias,x.media,x.simulada,x.media-x.simulada diferencia,
        CASE WHEN p.n_mediciones=x.n AND ABS(x.media-p.caudal_promedio)<0.001
        THEN 'OK' ELSE 'REVISAR' END control
        FROM x JOIN web10.Puntos p ON p.id_obra=x.IdObra JOIN api.Obra o ON o.id_obra=x.IdObra
        ORDER BY x.altas DESC,x.IdObra""")
    print("OB-0502-2196, abril y mayo de 2024. Lecturas antes del filtro WEB10.")
    tabla("""SELECT YEAR(FechaHoraMedicion) anio,MONTH(FechaHoraMedicion) mes,
        m.CanalTransmision,COUNT_BIG(*) filas,COUNT_BIG(CaudalLs) con_caudal,
        SUM(CASE WHEN CaudalLs<0 THEN 1 ELSE 0 END) negativos,
        SUM(CASE WHEN CaudalLs BETWEEN 100000 AND 1000000 THEN 1 ELSE 0 END) altas_admitidas,
        SUM(CASE WHEN CaudalLs>1000000 THEN 1 ELSE 0 END) sobre_limite,
        MAX(CaudalLs) max_bruto
        FROM mee.Medicion m WHERE IdObra=12736 AND FechaHoraMedicion>='20240401'
        AND FechaHoraMedicion<'20240601'
        GROUP BY YEAR(FechaHoraMedicion),MONTH(FechaHoraMedicion),m.CanalTransmision
        ORDER BY anio,mes,m.CanalTransmision""")

def verificar10(c):
    if not c.execute("SELECT OBJECT_ID('web10.Puntos','U')").fetchone()[0]:
        sys.exit("Falta el resumen WEB10. Usa iniciar_web10.py --preparar primero.")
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
            # El router cuenta filas del grupo interior. Conservar cada obra, aun si comparte UTM.
            grupo='GROUP BY UTM_Norte, UTM_Este'
            if query.count(grupo)!=1:
                raise RuntimeError("Revisar la agrupación de cuencas_hidrograficas.py")
            query=query.replace(grupo,grupo+', id_obra')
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
    print("WEB11 activo (por id_obra): cuencas, SHAC y usuarios locales. Reportes = registros de obras asociadas.")


# WEB12 | Lectura de la serie original. No cambia los endpoints de WEB11.
def informe12(cur,codigo,mes=''):
    from html import escape
    from collections import defaultdict
    from statistics import fmean
    from urllib.parse import urlencode
    obras=cur.execute("SELECT id_obra FROM api.Obra WHERE codigo=? AND naturaleza=2",codigo).fetchall()
    if len(obras)!=1:
        raise ValueError("Se requiere un código de obra superficial único.")
    filas=cur.execute("""SELECT FechaHoraMedicion,CanalTransmision,CaudalLs,AlturaLimnimetricaCm
        FROM mee.Medicion WHERE IdObra=? AND FechaHoraMedicion IS NOT NULL
        ORDER BY FechaHoraMedicion,CanalTransmision""",obras[0][0])
    grupos=defaultdict(list)
    for fecha,canal,q,h in filas:
        grupos[fecha.strftime('%Y-%m')].append((fecha,canal,float(q) if q is not None else None,h))
    if not grupos:
        raise ValueError("Sin mediciones fechadas para esta obra.")
    if mes not in grupos:
        mes='2024-04' if '2024-04' in grupos else max(grupos)
    def fmt(n):
        if n is None: return '—'
        return (format(n,',') if isinstance(n,int) else format(n,',.2f')).translate(str.maketrans(',.','.,'))
    def media(a):
        return fmt(fmean(a)) if a else '—'
    def resumen(rows):
        pares=[(q,h) for _,_,q,h in rows if q is not None]
        altas=[h for q,h in pares if q>=100000]
        base=[q for q,h in pares if 0<=q<=1000000]
        sim=[q for q,h in pares if 0<=q<=1000000 and not(q>=100000 and h==0)]
        return [fmt(len(rows)),fmt(len(pares)),fmt(len(altas)),fmt(altas.count(0)),
                fmt(altas.count(None)),fmt(sum(q>1000000 for q,h in pares)),
                fmt(len(base)-len(sim)),media(base),media(sim)]
    cuerpo=[]
    for periodo,rows in grupos.items():
        link=escape('?'+urlencode(dict(codigo=codigo,mes=periodo))+'#detalle')
        clase=' class="sel"' if periodo==mes else ''
        cuerpo.append(f'<tr{clase}><td><a href="{link}">{periodo}</a></td>'+
                      ''.join('<td>'+v+'</td>' for v in resumen(rows))+'</tr>')
    total=resumen([r for g in grupos.values() for r in g])
    detalle=[]
    for fecha,canal,q,h in grupos[mes]:
        alta=q is not None and q>=100000
        marca='Sin caudal' if q is None else 'Fuera de WEB11' if q<0 or q>1000000 else 'Incluida'
        if alta:
            marca+=' · '+('altura cero' if h==0 else 'sin altura' if h is None else 'altura distinta de cero')
        clase=' class="alerta"' if alta else ''
        detalle.append(f'<tr{clase}><td>{fecha:%d/%m/%Y %H:%M:%S}</td><td>{escape(str(canal)) if canal is not None else "—"}</td><td>{fmt(q)}</td><td>{fmt(h)}</td><td>{marca}</td></tr>')
    return f"""<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Calidad de caudal · {escape(codigo)}</title><style>
    body{{margin:auto;max-width:1190px;padding:4vw;background:#f1f6f7;color:#18344a;font:16px/1.5 system-ui}}
    b,a,h2{{color:#006b70}}h1{{margin:6px 0 14px}}section{{background:white;border:1px solid #d3e1e5;border-radius:12px;padding:18px;margin:18px 0}}
    div{{max-height:63vh;overflow:auto}}table{{border-spacing:0;width:100%;font-size:14px;font-variant-numeric:tabular-nums}}
    td,th{{padding:9px;text-align:right;border-bottom:1px solid #dae5e9;white-space:nowrap}}
    th{{position:sticky;top:0;background:#164c5c;color:white}}.sel,tfoot{{background:#d6f4ef;font-weight:bold}}.alerta{{background:#fff0d6}}
    input,button{{padding:9px;border:1px solid #8ba9af;border-radius:6px;font:inherit}}button{{background:#006b70;color:white;cursor:pointer}}
    </style><b>AGUAS TRANSPARENTES · WEB-12</b><h1>Calidad del caudal superficial</h1>
    <form>Código de obra <input name="codigo" value="{escape(codigo)}" required> <button>Consultar</button></form>
    <section><b>Serie completa · {escape(codigo)}</b><h2>Media WEB-11 {total[7]} L/s · Simulación {total[8]} L/s</h2>
    Se omiten en la simulación {total[6]} lecturas admitidas con caudal ≥ 100.000 L/s y altura igual a cero.
    La referencia WEB-11 admite de 0 a 1.000.000 L/s inclusive. Cada lectura pesa lo mismo.
    El umbral es exploratorio. Los datos y el mapa permanecen intactos.</section>
    <h2>Revisión mensual</h2><p>Selecciona un mes para ver las lecturas. Las altas incluyen todos los caudales ≥ 100.000 L/s, incluso los que superan un millón.
    Las columnas de altura se refieren solo a las altas. El guion indica ausencia de dato. Solo se muestran meses con registros fechados.</p>
    <div><table><thead><tr><th>Mes</th><th>Filas</th><th>Con caudal</th><th>Altas</th><th>Altura 0</th><th>Sin altura</th><th>&gt; 1 millón</th><th>Omitidas<br>en simulación</th><th>Media WEB-11<br>L/s</th><th>Simulada<br>L/s</th></tr></thead>
    <tbody>{''.join(cuerpo)}</tbody><tfoot><tr><td>Total</td>{''.join('<td>'+v+'</td>' for v in total)}</tr></tfoot></table></div>
    <h2 id="detalle">Lecturas originales · {mes}</h2><p>Las filas destacadas indican caudal elevado. La última columna muestra el tratamiento de WEB-11.</p>
    <div><table><thead><tr><th>Fecha y hora</th><th>Canal</th><th>Caudal (L/s)</th><th>Altura (cm)</th><th>Estado</th></tr></thead>
    <tbody>{''.join(detalle)}</tbody></table></div></html>"""

def instalar12(main,conectar):
    from fastapi.responses import HTMLResponse
    from html import escape
    @main.app.get('/web12',response_class=HTMLResponse)
    def calidad(codigo:str='OB-0502-2196',mes:str=''):
        try:
            with closing(conectar()) as cn:
                return informe12(cn.cursor(),codigo.strip(),mes)
        except ValueError as exc:
            return HTMLResponse(escape(str(exc))+' <a href="/web12">Volver</a>',status_code=400)
    print("WEB12 activo. Auditoría de solo lectura en http://127.0.0.1:8000/web12")


def iniciar():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--confiar-certificado-local", action="store_true",
                        help="Solo para un certificado local de desarrollo sin cadena de confianza.")
    parser.add_argument("--diagnostico", action="store_true", help="Probar SQL sin abrir el servidor web.")
    parser.add_argument("--auditoria",action="store_true",help="Solo lectura. Requiere WEB10 preparado.")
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
        if args.auditoria:
            verificar10(cur)
            auditoria11(cur)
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
    instalar12(main,conectar)
    uvicorn.run(main.app, host="127.0.0.1", port=8000)


if __name__ == "__main__":
    try:
        iniciar()
    except pyodbc.Error as error:
        sys.exit(f"Error SQL local: {error}")
