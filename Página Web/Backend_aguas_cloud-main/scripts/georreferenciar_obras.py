#!/usr/bin/env python3
"""
Georreferencia las obras de dw.Obra: huso resuelto, lat/lon y si la coordenada
cae dentro de Chile continental (alguna cuenca BNA de la DGA).

Reemplaza, del lado del DW, a frontend-aguas/scripts/generar_mascara_cuencas.py:
la misma máscara y la misma conversión, pero el resultado queda como columnas
de dw.Obra (huso_resuelto, lat, lon, coordenada_valida) en vez de una lista de
coordenadas embarcada en el frontend. El script del frontend se mantiene hasta
que el mapa lea la columna.

Por qué fuera de SQL
--------------------
- La máscara son los polígonos BNA a resolución completa (6,8 MB). Simplificarlos
  cambia veredictos en la costa, que es justo el error que se corrigió.
- La conversión UTM -> lat/lon tiene que ser idéntica a la del mapa, así que se
  llama al mismo módulo del frontend vía node en vez de reimplementarla.
- El HUSO de la DGA viene como 1/2 y no es confiable: el módulo prueba los husos
  18 y 19 y elige el que cae más cerca del centro de Chile.

Flujo
-----
    dw.Obra --(lee)--> este script --(escribe)--> stg.Obra_Geo
        --> EXEC etl.usp_aplicar_georreferenciacion --> dw.Obra

Requiere sql/modelo/05e_georreferenciacion.sql aplicado.

Uso
---
    # simula: calcula y muestra el resumen, no escribe nada (por defecto)
    uv run --with mssql-python --with azure-identity --with pyshp --with shapely \\
        python scripts/georreferenciar_obras.py

    # aplica en la base
    uv run ... python scripts/georreferenciar_obras.py --aplicar

    # solo las obras sin evaluar (las nuevas de la última carga)
    uv run ... python scripts/georreferenciar_obras.py --pendientes --aplicar

Autenticación: Entra ID con la sesión de `az login` (ActiveDirectoryDefault).
Servidor y base se pueden cambiar con SQL_SERVER y SQL_DATABASE.

Requiere `node` en el PATH y frontend-aguas/ como carpeta hermana de este repo.
"""

import argparse
import json
import os
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from urllib.request import urlopen

RAIZ = Path(__file__).resolve().parent.parent
UTM_CONVERTER = RAIZ.parent / "frontend-aguas" / "src" / "utils" / "utmConverter.js"
REGIONES_JS = RAIZ.parent / "frontend-aguas" / "src" / "constants" / "regionesChile.js"

SQL_SERVER = os.environ.get("SQL_SERVER", "aguas-trasparentes.database.windows.net")
SQL_DATABASE = os.environ.get("SQL_DATABASE", "Aguas_Trasparentes")

# Mapoteca digital de la DGA -> Cuencas -> "Cuencas BNA" (shapefile, 2000).
# https://dga.mop.gob.cl/mapoteca-digital/
CUENCAS_URL = "https://dga.mop.gob.cl/uploads/sites/13/2024/07/Cuencas_BNA-1.zip"
CACHE = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "aguas"

CONVERSOR_JS = """
import { convertPuntoUTMtoLatLon } from '__UTILS__';
import { RANGOS_UTM_REGIONES } from '__REGIONES__';
import { readFileSync, writeFileSync } from 'fs';
const obras = JSON.parse(readFileSync(process.argv[2], 'utf8'));
writeFileSync(process.argv[3], JSON.stringify(obras.map(o => {
  const c = convertPuntoUTMtoLatLon(o);
  // null = no se puede evaluar (sin coordenada, sin región o región sin rango)
  const r = RANGOS_UTM_REGIONES[o.cod_region];
  const en_region = (!o.utm_norte || !r) ? null : (o.utm_norte >= r.min && o.utm_norte <= r.max);
  return { ...o, lat: c.lat, lon: c.lon, huso: c.zone_used ?? null, en_region };
})));
"""


def conectar():
    import mssql_python

    return mssql_python.connect(
        f"Server=tcp:{SQL_SERVER},1433;Database={SQL_DATABASE};"
        "Authentication=ActiveDirectoryDefault;Encrypt=yes;"
    )


def cargar_mascara():
    import shapefile  # pyshp
    from shapely.geometry import shape
    from shapely.ops import unary_union
    from shapely.prepared import prep

    CACHE.mkdir(parents=True, exist_ok=True)
    zip_path = CACHE / "Cuencas_BNA.zip"
    if not zip_path.exists():
        print(f"  bajando {CUENCAS_URL}")
        with urlopen(CUENCAS_URL, timeout=300) as r:
            zip_path.write_bytes(r.read())
    with tempfile.TemporaryDirectory() as td, zipfile.ZipFile(zip_path) as z:
        z.extractall(td)
        shps = list(Path(td).rglob("*.shp"))
        if not shps:
            sys.exit("No se encontró ningún .shp dentro del zip de Cuencas BNA")
        sf = shapefile.Reader(str(shps[0]))
        poligonos = []
        for forma in sf.shapes():
            g = shape(forma.__geo_interface__)
            poligonos.append(g if g.is_valid else g.buffer(0))  # cierra anillos mal formados
    print(f"  {len(poligonos)} cuencas")
    return prep(unary_union(poligonos))


def leer_obras(cn, solo_pendientes: bool) -> list:
    cur = cn.cursor()
    cur.execute(
        "SELECT id_obra, codigo, utm_norte, utm_este, cod_region FROM dw.Obra"
        + (" WHERE coordenada_valida IS NULL" if solo_pendientes else "")
    )
    cols = [d[0] for d in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def convertir(obras: list) -> list:
    """Proyecta con el mismo código que el mapa, vía node."""
    if not UTM_CONVERTER.exists():
        sys.exit(f"No encuentro {UTM_CONVERTER}: frontend-aguas debe ser carpeta hermana de este repo")
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        js = tmp / "conv.mjs"
        js.write_text(CONVERSOR_JS.replace("__UTILS__", UTM_CONVERTER.as_uri())
                      .replace("__REGIONES__", REGIONES_JS.as_uri()))
        entrada, salida = tmp / "in.json", tmp / "out.json"
        entrada.write_text(json.dumps(obras))
        subprocess.run(["node", str(js), str(entrada), str(salida)], check=True)
        return json.loads(salida.read_text())


def evaluar(obras: list, mascara) -> list:
    from shapely.geometry import Point

    filas = []
    for o in obras:
        tiene = o["lat"] is not None and o["lon"] is not None
        dentro = tiene and mascara.contains(Point(o["lon"], o["lat"]))
        filas.append(
            {
                "id_obra": o["id_obra"],
                "codigo": o["codigo"],
                "utm_norte": o["utm_norte"],
                "utm_este": o["utm_este"],
                "cod_region": o["cod_region"],
                "huso_resuelto": o["huso"] if tiene else None,
                "lat": round(o["lat"], 6) if tiene else None,
                "lon": round(o["lon"], 6) if tiene else None,
                "coordenada_valida": 1 if dentro else 0,
                "coordenada_en_region": None if o["en_region"] is None else int(o["en_region"]),   # diagnóstico
            }
        )
    return filas


def aplicar(cn, filas: list) -> None:
    cur = cn.cursor()
    cur.execute("DELETE stg.Obra_Geo")  # restos de una corrida cortada
    cur.executemany(
        "INSERT stg.Obra_Geo (id_obra, utm_norte, utm_este, huso_resuelto, lat, lon, coordenada_valida) "
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
            (f["id_obra"], f["utm_norte"], f["utm_este"], f["huso_resuelto"],
             f["lat"], f["lon"], f["coordenada_valida"])
            for f in filas
        ],
    )
    cur.execute("EXEC etl.usp_aplicar_georreferenciacion")
    cols = [d[0] for d in cur.description]
    resultado = dict(zip(cols, cur.fetchone()))
    cn.commit()
    print("\nAplicado en dw.Obra:")
    for k, v in resultado.items():
        print(f"  {k:28} {v}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--aplicar", action="store_true", help="escribir en la base (por defecto solo simula)")
    ap.add_argument("--detalle", action="store_true", help="listar las obras fuera del rango de su región")
    ap.add_argument("--pendientes", action="store_true", help="solo obras con coordenada_valida NULL")
    args = ap.parse_args()

    print("Cuencas BNA:")
    mascara = cargar_mascara()

    print("Obras:")
    cn = conectar()
    obras = leer_obras(cn, args.pendientes)
    print(f"  {len(obras)} desde dw.Obra" + (" (pendientes)" if args.pendientes else ""))
    if not obras:
        return
    filas = evaluar(convertir(obras), mascara)

    fuera = [f for f in filas if not f["coordenada_valida"]]
    husos = {h: sum(f["huso_resuelto"] == h for f in filas) for h in (18, 19, None)}
    print(f"\n  dentro de una cuenca: {len(filas) - len(fuera)}")
    print(f"  fuera o sin coordenada: {len(fuera)}")
    print(f"  huso 18: {husos[18]}  huso 19: {husos[19]}  sin huso: {husos[None]}")
    for f in sorted(fuera, key=lambda f: (f["cod_region"] or 0, f["codigo"])):
        pos = f"lat {f['lat']:9.4f} lon {f['lon']:9.4f}" if f["lat"] is not None else "sin coordenada"
        print(f"    {f['codigo']:14} región {f['cod_region']}  {f['utm_norte']}|{f['utm_este']}  {pos}")

    # Coherencia con la región declarada, solo entre las que están en Chile.
    # SOLO DIAGNÓSTICO, no se guarda: los rangos de norte UTM del frontend
    # (RANGOS_UTM_REGIONES) son gruesos y se traslapan. Medido el 2026-11-04:
    # marca 7 obras, todas de Atacama y todas por el tope de la región 3
    # (7.100.000 ~ -26,2°, la región llega a ~-25,3°). Hacerlo bien pide los
    # polígonos regionales (IDE Chile), como se hace con las cuencas BNA.
    from collections import Counter
    otra = [f for f in filas if f["coordenada_valida"] and f["coordenada_en_region"] == 0]
    sin_eval = sum(f["coordenada_en_region"] is None for f in filas)
    print(f"\n  dentro de Chile pero fuera del rango de su región: {len(otra)}   (sin poder evaluar: {sin_eval})")
    print(f"  por región declarada: {dict(sorted(Counter(f['cod_region'] for f in otra).items()))}")
    if args.detalle:
        for f in sorted(otra, key=lambda f: (f["cod_region"] or 0, f["codigo"])):
            print(f"    {f['codigo']:14} región {f['cod_region']}  norte {f['utm_norte']}  lat {f['lat']:9.4f} lon {f['lon']:9.4f}")

    if args.aplicar:
        aplicar(cn, filas)
    else:
        print("\nSimulación: no se escribió nada. Usar --aplicar para guardar en dw.Obra.")


if __name__ == "__main__":
    main()
