"""Vista previa local. No reemplaza la georreferenciación BNA."""
import argparse, json, re, math
from pathlib import Path
from collections import Counter
from math import sin,cos,tan,sqrt,pi
from contextlib import closing
ROOT=Path(__file__).resolve().parent

def utm(e,n,z):
    # Inversa de Mercator transversa, WGS84 hemisferio sur.
    a=6378137.; f=1/298.257223563
    q=f*(2-f); ep=q/(1-q); k=.9996
    u=(n-10000000)/k/(a*(1-q/4-3*q*q/64-5*q**3/256))
    b=(1-sqrt(1-q))/(1+sqrt(1-q))
    p=u+(1.5*b-27*b**3/32)*sin(2*u)+(21*b*b/16-55*b**4/32)*sin(4*u)+151*b**3/96*sin(6*u)+1097*b**4/512*sin(8*u)
    t=tan(p)**2; c=ep*cos(p)**2; v=a/sqrt(1-q*sin(p)**2)
    r=a*(1-q)/(1-q*sin(p)**2)**1.5
    d=(e-500000)/(v*k)
    lat=p-v*tan(p)/r*(d*d/2-(5+3*t+10*c-4*c*c-9*ep)*d**4/24+(61+90*t+298*c+45*t*t-252*ep-3*c*c)*d**6/720)
    lon=(d-(1+2*t+c)*d**3/6+(5-2*c+28*t-3*c*c+8*ep+24*t*t)*d**5/120)/cos(p)
    return (z*6-183+lon*180/pi,lat*180/pi)

def dentro(x,y,anillo):
    ok=False
    a,b=anillo[-1][:2]
    for punto in anillo:
        c,d=punto[:2]
        if (b>y)!=(d>y) and x<(a-c)*(y-d)/(b-d)+c: ok=not ok
        a,b=c,d
    return ok

def mascara(path):
    datos=json.loads(path.read_text(encoding='utf-8-sig'))
    pol=[]
    for feat in datos['features']:
        g=feat.get('geometry') or {}
        if g.get('type') not in ('Polygon','MultiPolygon'): continue
        for rings in ([g['coordinates']] if g['type']=='Polygon' else g['coordinates']):
            if not rings or not rings[0]: continue
            xs,ys=zip(*(p[:2] for p in rings[0]))
            if min(xs)<-180 or max(xs)>180 or min(ys)<-90 or max(ys)>90:
                raise ValueError('Se requiere GeoJSON en longitud/latitud WGS84.')
            pol.append((min(xs),max(xs),min(ys),max(ys),rings))
    if not pol: raise ValueError('Sin polígonos utilizables')
    def contiene(x,y):
        return any(l<=x<=r and b<=y<=t and dentro(x,y,h[0]) and
                   not any(dentro(x,y,i) for i in h[1:]) for l,r,b,t,h in pol)
    return contiene

def candidatos(filas,contiene):
    out=[]; estados=Counter()
    for oid,vid,e,n,h in filas:
        if not (e and n and 100000<=e<=900000 and 1000000<n<10000000 and e==int(e) and n==int(n)):
            estados['fuera de rango']+=1
            continue
        posibles=[z for z in (18,19) if contiene(*utm(e,n,z))]
        estados[(str(h),tuple(posibles))]+=1
        if len(posibles)==1: out.append((int(oid),int(vid),int(e),int(n),posibles[0]))
    return out,estados

def main():
    import pyodbc
    p=argparse.ArgumentParser()
    p.add_argument('--aplicar',action='store_true')
    p.add_argument('--confiar-certificado-local',action='store_true')
    p.add_argument('--geo',type=Path,default=Path('../frontend-aguas-main/public/geo/shacs_10pct.geojson'))
    args=p.parse_args()
    if not args.geo.is_file(): p.error('No se encontró '+str(args.geo.absolute())+' . Indica --geo "ruta al GeoJSON"')
    print('Máscara de prueba:',args.geo)
    contiene=mascara(args.geo)
    cadena='DRIVER={ODBC Driver 18 for SQL Server};SERVER=localhost;DATABASE=GestionHidrica;Trusted_Connection=yes;Encrypt=yes;TrustServerCertificate='+('yes' if args.confiar_certificado_local else 'no')+';'
    with closing(pyodbc.connect(cadena,timeout=10,autocommit=False)) as cn:
        c=cn.cursor()
        c.execute("SET NOCOUNT ON; SET XACT_ABORT ON; SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON; SET LOCK_TIMEOUT 30000;")
        filas=c.execute("""WITH v AS (SELECT *, ROW_NUMBER() OVER(PARTITION BY IdObra ORDER BY NumeroVersion DESC,IdObraVersion DESC) rn FROM mee.ObraVersion)
            SELECT IdObra,IdObraVersion,UtmEste,UtmNorte,Huso FROM v WHERE rn=1""").fetchall()
        cn.rollback()
        rows,estados=candidatos(filas,contiene)
        print('Obras:',len(filas),'Con una zona candidata:',len(rows),'Excluidas:',len(filas)-len(rows))
        for key,num in estados.items(): print('Origen y candidatos:',key,num)
        if not rows: raise SystemExit('Sin coincidencias únicas. No se hicieron cambios.')
        if not args.aplicar:
            print('Solo diagnóstico. Para instalar la vista previa agrega --aplicar.')
            return
        sql=(ROOT/'mapa.sql').read_text(encoding='utf-8-sig')
        try:
            c.execute('CREATE TABLE #zonas (obra int PRIMARY KEY, version_id bigint, este int, norte int, zona int)')
            c.executemany('INSERT INTO #zonas VALUES (?,?,?,?,?)',rows)
            for batch in re.split(r'(?im)^GO\s*$',sql):
                if batch.strip():
                    c.execute(batch)
                    while c.nextset(): pass
            for nombre in ('api.Obra','dw.Cuencas_Regiones','dw.Puntos_Mapa','dw.Filtros_Reactivos_Stats'):
                num=c.execute('SELECT COUNT_BIG(*) FROM '+nombre).fetchval()
                print(nombre,num,'filas')
                if not num: raise ValueError('Resultado vacío en '+nombre)
            if c.execute('SELECT COUNT_BIG(*) FROM api.Obra').fetchval()!=len(filas): raise ValueError('Número de obras inconsistente')
            print('Pares UTM distintos:',c.execute('SELECT COUNT_BIG(*) FROM (SELECT DISTINCT UTM_Norte,UTM_Este FROM dw.Puntos_Mapa) p').fetchval())
            cn.commit()
        except BaseException:
            cn.rollback()
            raise
        print('Instalación confirmada. Reinicia iniciar_local.py. Posiciones preliminares.')
if __name__=='__main__': main()
