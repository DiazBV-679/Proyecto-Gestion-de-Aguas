"""Inventario local de solo lectura para Aguas Transparentes. Python 3.12."""
import argparse
from contextlib import closing
import json
from pathlib import Path
from datetime import datetime
import pyodbc

COLUMNAS = """
SELECT s.name esquema,o.name objeto,o.type_desc tipo,c.name columna,
       TYPE_NAME(c.user_type_id) tipo_dato,c.max_length bytes_max,c.precision precision_num,
       c.scale escala,c.is_nullable admite_nulo
FROM sys.objects o JOIN sys.schemas s ON s.schema_id=o.schema_id
JOIN sys.columns c ON c.object_id=o.object_id
WHERE o.type IN ('U','V') AND (s.name IN ('mee','geo','api','dw','stg_compat')
 OR (s.name='actor' AND o.name='Junta'))
ORDER BY s.name,o.name,c.column_id"""
CLAVES = """
SELECT OBJECT_SCHEMA_NAME(parent_object_id) esquema,OBJECT_NAME(parent_object_id) objeto,
 COL_NAME(parent_object_id,parent_column_id) columna,
 OBJECT_SCHEMA_NAME(referenced_object_id) esquema_destino,OBJECT_NAME(referenced_object_id) destino,
 COL_NAME(referenced_object_id,referenced_column_id) columna_destino
FROM sys.foreign_key_columns
WHERE OBJECT_SCHEMA_NAME(parent_object_id) IN ('mee','geo')
ORDER BY 1,2,3"""
PERFIL = """
WITH versiones AS (
 SELECT IdObra,Huso,UtmNorte,UtmEste,Naturaleza,
 ROW_NUMBER() OVER(PARTITION BY IdObra ORDER BY NumeroVersion DESC) AS rn
 FROM mee.ObraVersion
)
SELECT Huso,Naturaleza,COUNT_BIG(*) AS obras,
 SUM(CASE WHEN UtmEste IS NULL OR UtmNorte IS NULL THEN 1 ELSE 0 END) AS sin_par_utm,
 SUM(CASE WHEN ROUND(UtmEste,0)<>UtmEste OR ROUND(UtmNorte,0)<>UtmNorte THEN 1 ELSE 0 END) AS con_decimales
FROM versiones WHERE rn=1 GROUP BY Huso,Naturaleza ORDER BY Huso,Naturaleza"""
CONSULTAS = dict(columnas=COLUMNAS,relaciones=CLAVES,
 obras="SELECT COUNT_BIG(*) total FROM mee.Obra",
 versiones="""SELECT COUNT_BIG(*) total,COUNT(DISTINCT IdObra) obras_con_version,
 MAX(NumeroVersion) maxima_version FROM mee.ObraVersion""",
 perfil_mayor_numero_version=PERFIL)
def revisar(cn):
    datos={}
    for nombre,sql in CONSULTAS.items():
        try:
            with closing(cn.cursor()) as cur:
                cur.execute(sql)
                campos=[d[0] for d in cur.description]
                datos[nombre]=[dict(zip(campos,fila)) for fila in cur.fetchall()]
                print(nombre, datos[nombre] if nombre in ('obras','versiones') else len(datos[nombre]))
        except pyodbc.Error as exc:
            datos[nombre]={'estado_sql':str(exc.args[0])[:5]}
            print('Revisar',nombre,exc)
    return datos

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--confiar-certificado-local',action='store_true')
    args=p.parse_args()
    cadena=('DRIVER={ODBC Driver 18 for SQL Server};SERVER=localhost;DATABASE=GestionHidrica;'
            'Trusted_Connection=yes;Encrypt=yes;TrustServerCertificate='+
            ('yes' if args.confiar_certificado_local else 'no')+';')
    with closing(pyodbc.connect(cadena,timeout=8,autocommit=True)) as cn:
        cn.timeout=45
        datos=revisar(cn)
    ruta=Path.cwd()/datetime.now().strftime('modelo_mee_%Y%m%d_%H%M%S_%f.json')
    with ruta.open('x',encoding='utf-8') as f:
        json.dump(datos,f,ensure_ascii=False,indent=2,default=str)
    print('Informe:',ruta)
if __name__=='__main__':
    try: main()
    except pyodbc.Error as e: raise SystemExit(str(e))
