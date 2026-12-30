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
def _sql_estadisticas():
    campos = []
    for p, (col, _) in METRICAS.items():
        for nombre, funcion in [('n','COUNT_BIG'), ('media','AVG'), ('min','MIN'),
                                ('max','MAX'), ('desv','STDEV')]:
            campos.append(f'{funcion}(CAST({col} AS float)) AS {p}_{nombre}')
        for nombre, funcion in [('inicio','MIN'), ('fin','MAX')]:
            campos.append(f'CAST({funcion}(CASE WHEN {col} IS NOT NULL THEN FechaHoraMedicion END) AS date) AS {p}_{nombre}')
    return 'SELECT ' + ', '.join(campos) + ' FROM mee.Medicion WHERE IdObra = ?'


def _sql_diario():
    campos = ['IdObra AS id_obra', 'CAST(FechaHoraMedicion AS date) AS fecha',
              'MAX(TotalizadorM3) AS totalizador_max']
    for p, (col, _) in METRICAS.items():
        campos.extend([f'COUNT_BIG({col}) AS {p}_n',
                       f'SUM(CAST({col} AS float)) AS {p}_suma'])
    return ('(SELECT ' + ', '.join(campos) +
            ' FROM mee.Medicion WHERE IdObra = ? AND FechaHoraMedicion IS NOT NULL'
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

    puntos._estadisticas_punto = estadisticas
    series.execute_query = consulta_series
    print('WEB08 activo: estadísticas individuales y series diarias desde mee.Medicion.')


def iniciar():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--confiar-certificado-local", action="store_true",
                        help="Solo para un certificado local de desarrollo sin cadena de confianza.")
    parser.add_argument("--diagnostico", action="store_true", help="Probar SQL sin abrir el servidor web.")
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
            ("api.Obra", "utm_norte, utm_este, coordenada_valida"),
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
    if args.diagnostico:
        return
    os.environ["CORS_ALLOW_ORIGINS"] = "http://localhost:4321"
    import main
    # Solo en este proceso. El pool y los reintentos usan la misma fábrica.
    main.db.create_db_connection = conectar
    adaptar(main)
    uvicorn.run(main.app, host="127.0.0.1", port=8000)


if __name__ == "__main__":
    try:
        iniciar()
    except pyodbc.Error as error:
        sys.exit(f"Error al conectar a SQL Server local: {error}")
