"""Ejecutar junto a main.py con Python 3.12. Solo para SQL Server en este PC."""
import argparse
from contextlib import closing
import os
import re
import sys
import pyodbc
import uvicorn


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
    uvicorn.run(main.app, host="127.0.0.1", port=8000)


if __name__ == "__main__":
    try:
        iniciar()
    except pyodbc.Error as error:
        sys.exit(f"Error al conectar a SQL Server local: {error}")
