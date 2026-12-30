"""Auditoría local de solo lectura. Ejecutar desde Backend_aguas_cloud-main."""
import argparse, csv, json, re
from collections import Counter
from contextlib import closing
from datetime import datetime
from decimal import Decimal as D
from pathlib import Path

DIAS=(31,28,31,30,31,30,31,31,30,31,30,31)
SQL="""SELECT d.IdDerechoDeclarado,v.Codigo,v.NumeroVersion,d.VolumenAnualOrigen,
 m.Mes,m.CaudalOrigen
 FROM mee.DerechoDeclarado d JOIN mee.ObraVersion v ON v.IdObraVersion=d.IdObraVersion
 LEFT JOIN mee.DerechoDeclaradoMes m ON m.IdDerechoDeclarado=d.IdDerechoDeclarado
 ORDER BY d.IdDerechoDeclarado,m.Mes"""
ANUAL="""WITH diario AS (
 SELECT m.IdObra,CAST(m.FechaHoraMedicion AS date) dia,MAX(m.TotalizadorM3) lectura
 FROM mee.Medicion m JOIN api.Obra o ON m.IdObra=o.id_obra
 WHERE o.codigo=? AND m.TotalizadorM3>=0 AND m.FechaHoraMedicion IS NOT NULL
 GROUP BY m.IdObra,CAST(m.FechaHoraMedicion AS date))
 SELECT IdObra,dia,lectura FROM diario ORDER BY IdObra,dia"""

def evaluar(filas):
    clave,codigo,version,vol=filas[0][:4]
    v=D(str(vol)) if vol is not None else None
    q={}
    problemas=[]
    for *_,mes,x in filas:
        if mes is None: continue
        if mes not in range(1,13) or mes in q: problemas.append('mes_invalido_o_repetido')
        elif x is not None: q[mes]=D(str(x))
    if v is None: problemas.append('sin_volumen')
    elif v<0: problemas.append('volumen_negativo')
    if len(q)!=12: problemas.append('meses_incompletos')
    if any(x<0 for x in q.values()): problemas.append('caudal_negativo')
    calc=error=perfil=None
    if not problemas:
        perfil='constante' if len(set(q.values()))==1 else 'variable'
        calc=sum(q[i]*d for i,d in enumerate(DIAS,1))*D('86.4')
        error=abs(calc-v)
        if v==calc==0: estado='ambos_cero_sin_evidencia'
        elif error==0: estado='coincide'
        elif error<=D('0.5'): estado='diferencia_hasta_medio_m3'
        else: estado='diferencia_mayor'
    else: estado='no_comparable'
    return dict(declaracion=clave,codigo=codigo,version=version,meses=len(q),
                volumen_origen=v,estimacion_m3_365=calc,diferencia_absoluta=error,
                perfil=perfil,estado=estado,motivos='|'.join(sorted(set(problemas))))

def anual(filas):
    grupos={}
    for obra,d,x in filas:
        grupos.setdefault((obra,d.year),[]).append((str(d),D(str(x))))
    salida=[]
    for obra in sorted({o for o,_ in grupos}):
        for year in range(2019,2027):
            a=grupos.get((obra,year),[])
            delta=a[-1][1]-a[0][1] if a else None
            estado=('sin_lecturas_utilizables' if not a else 'lectura_unica' if len(a)<2 else
                    'retroceso' if delta<0 else 'sin_avance' if delta==0 else 'avance')
            salida.append(dict(obra=obra,anio=year,dias=len(a),estado=estado,
               primera=a[0][0] if a else None,ultima=a[-1][0] if a else None,
               retrocesos_internos=sum(y[1]<x[1] for x,y in zip(a,a[1:])),
               diferencia_m3=str(delta) if estado=='avance' else None))
    return salida

def localizar(raiz):
    if not raiz.is_dir(): return []
    patron=re.compile(r'no figura en el cat.logo|volumen anual permitido|ejercicio del derecho|caudal_autorizado|getPuntoDerechos|extracciones anuales vs',re.I)
    return [f'{p.relative_to(raiz).as_posix()}:{i}' for p in sorted(raiz.rglob('*'))
            if p.is_file() and p.suffix.lower() in {'.js','.jsx','.ts','.tsx','.astro'}
            for i,linea in enumerate(p.read_text(encoding='utf-8',errors='replace').splitlines(),1)
            if patron.search(linea)]

def main():
    import pyodbc
    from itertools import groupby
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--confiar-certificado-local',action='store_true')
    p.add_argument('--frontend',type=Path,default=Path('../frontend-aguas-main/src'))
    args=p.parse_args()
    cadena=('DRIVER={ODBC Driver 18 for SQL Server};SERVER=localhost;DATABASE=GestionHidrica;'
            'Trusted_Connection=yes;Encrypt=yes;TrustServerCertificate='+
            ('yes' if args.confiar_certificado_local else 'no')+';')
    with closing(pyodbc.connect(cadena,timeout=10,autocommit=True)) as cn:
        c=cn.cursor()
        datos=[evaluar(list(g)) for _,g in groupby(c.execute(SQL),key=lambda x:x[0])]
        if not datos: raise SystemExit('No hay declaraciones visibles.')
        periodos=anual(c.execute(ANUAL,'OB-0503-568'))
    informe=dict(hipotesis='L/s constantes por mes y volumen en m3 durante 365 días. No acredita unidades ni autorización.',
        declaraciones_todas_las_versiones=len(datos),estados=Counter(d['estado'] for d in datos),
        motivos_no_exclusivos=Counter(m for d in datos for m in d['motivos'].split('|') if m),
        perfiles_comparables=Counter(d['perfil'] for d in datos if d['perfil']),
        prueba=[d for d in datos if d['codigo']=='OB-0503-568'],totalizador_prueba=periodos,
        componentes_y_lineas=localizar(args.frontend))
    carpeta=Path('WEB09B_'+datetime.now().strftime('%Y%m%d_%H%M%S_%f'))
    carpeta.mkdir()
    with (carpeta/'detalle_local.csv').open('x',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(datos[0]),delimiter=';')
        w.writeheader()
        for d in datos:
            if str(d['codigo']).lstrip().startswith(('=','+','-','@')): d={**d,'codigo':"'"+str(d['codigo'])}
            w.writerow(d)
    (carpeta/'resumen_web09b.json').write_text(json.dumps(informe,indent=2,ensure_ascii=False,default=str),encoding='utf-8')
    print('Declaraciones:',len(datos),dict(informe['estados']))
    print('Resultados en',carpeta.resolve())
    if not informe['componentes_y_lineas']: print('Sin coincidencias en el frontend. Revisa --frontend (ruta a src).')
if __name__=='__main__': main()
