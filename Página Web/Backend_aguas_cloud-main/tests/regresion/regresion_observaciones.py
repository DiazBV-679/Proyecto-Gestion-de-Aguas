#!/usr/bin/env python3
"""
Regresión de las observaciones de la DGA contra la API (H4).

Recorre un caso concreto por observación (las 32 originales y las nuevas de
septiembre de 2026) y deja el resultado en JSON y en una tabla Markdown para el
acta (docs/ACTA-REGRESION-OBSERVACIONES.md). Los casos son los que citó la DGA
en la planilla consolidada, para que la evidencia sea la misma que ellos
revisaron.

Estados:
    PASA    el chequeo automático se cumple
    FALLA   no se cumple: revisar antes de cerrar la observación
    INFO    cifra para comparar a mano con el software MEE (no hay umbral)
    ERROR   la API no respondió o la respuesta no tiene la forma esperada
    MANUAL  se verifica en la interfaz (lista al final de la salida)

Uso:
    uv run --no-project --with requests python tests/regresion/regresion_observaciones.py \
        --base-url https://aguatrasparenteapi-h2d4gvbcfvcjfycr.eastus2-01.azurewebsites.net

    # local
    uv run --no-project --with requests python tests/regresion/regresion_observaciones.py \
        --base-url http://localhost:8000

Solo hace GET y un POST de lectura (/puntos/estadisticas). No escribe nada.
Debe correr DESPUÉS del corte (08) y del despliegue de H2: antes, la API lee
las tablas viejas y varios casos fallan por diseño.
"""

import argparse
import json
import sys
import time
import unicodedata
from datetime import datetime
from pathlib import Path

import requests

SALIDA = Path(__file__).resolve().parent / "salida"
TIMEOUT = 120
REINTENTOS = 3
ESPERA_REINTENTO = 10  # segundos, se multiplica por el N° de intento

# Verificación en la interfaz: (observación, qué mirar)
MANUALES = [
    ("0.1", "Botón de información arriba a la derecha con el texto explicativo"),
    ("0.4", "Logo DGA legible en el encabezado (placa blanca)"),
    ("1.1", "Región ordenada de norte a sur: Arica y Parinacota primero, Magallanes al final"),
    ("1.3", "El filtro se llama 'Naturaleza de la obra'"),
    ("1.4", "'Buscar código de obra' es el primer filtro"),
    ("1.6", "La información inicial dice que las obras sin extracciones en MEE no están"),
    ("1.9", "Dice 'Servicio Sanitario Rural' (filtro, panel del punto y descarga)"),
    ("1.10", "El panel de filtros ya no tiene 'Ordenar por caudal' (filtro eliminado el 9-11-2026)"),
    ("1.11", "El panel de filtros ya no tiene 'Cantidad de puntos límite' (filtro eliminado el 9-11-2026)"),
    ("1.12", "El panel de filtros ya no tiene 'Caudal promedio extraído' (filtro eliminado el 9-11-2026)"),
    ("1.13", "El botón dice 'Consultar Obra de captación'"),
    ("2.1", "'Tipo de transmisión' con el valor en palabras"),
    ("2.2", "Indicadores rotulados como históricos / periodo indicado"),
    ("2.4", "El popup ya no muestra 'Caudal prom. histórico' ni 'Nº mediciones históricas'"),
    ("3.1", "Selector superficial / subterránea en el panel de cuenca, sin 'Todos'"),
    ("4.1", "Ningún gráfico mezcla superficial con subterránea"),
    ("4.2", "No aparece 'Totalizador máx' en los gráficos"),
    ("4.5", "No existe el gráfico de altura limnimétrica mensual"),
    ("4.6", "Nivel freático solo en subterránea"),
    ("5.1", "'Coordenadas' en UTM WGS84 con el huso"),
    ("5.2", "Dice 'SHAC', no 'Sector SHAC'"),
    ("5.3", "Junta por nombre (o 'Código N (sin nombre en el catálogo)'); sin 'Participa' ni 'Representa'"),
    ("5.4", "'Tipo de transmisión' en el panel del punto"),
    ("5.5", "OB-0202-304: los caudales cero se muestran como 0, no como guion"),
    ("5.6", "No aparece 'Último Informante'"),
    ("6.3", "Sección rotulada 'CPA (L/s)' solo si viene del catálogo; si no, 'registrado por el usuario'"),
    ("6.4", "Volumen anual permitido 'No informado' (no calculado); el gráfico sin línea de permitido"),
    ("6.5", "Rediseño de la sección de derechos (DAA vinculados, CBR, otros): bloqueado por datos de DTI"),
    ("7.1", "Descarga: 'Fecha y hora de medición' con hora; región por nombre; huso 18S/19S; sin código SHAC"),
]


def normalizar(texto):
    sin_tildes = unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode()
    return sin_tildes.lower()


class Api:
    def __init__(self, base):
        self.base = base.rstrip("/") + "/api"
        self.s = requests.Session()

    def _pedir(self, metodo, ruta, **kw):
        """Reintenta ante 5xx y errores de red: la base serverless se pausa y el
        primer intento tras una pausa falla (CLAUDE.md). Un 4xx no se reintenta."""
        for intento in range(1, REINTENTOS + 1):
            try:
                r = self.s.request(metodo, self.base + ruta, timeout=TIMEOUT, **kw)
                if r.status_code < 500 or intento == REINTENTOS:
                    r.raise_for_status()
                    return r.json()
            except (requests.ConnectionError, requests.Timeout):
                if intento == REINTENTOS:
                    raise
            time.sleep(ESPERA_REINTENTO * intento)

    def get(self, ruta, **params):
        return self._pedir("GET", ruta, params=params)

    def post(self, ruta, cuerpo):
        return self._pedir("POST", ruta, json=cuerpo)

    # ayudas
    def puntos_por_codigo(self, codigo, **extra):
        return self.get("/puntos", codigo_obra=codigo, limit=50, **extra)

    def punto(self, codigo):
        pts = self.puntos_por_codigo(codigo)
        if not pts:
            raise LookupError(f"{codigo} no está en el mapa")
        # Como el frontend: el punto buscado por código abre ESA obra, aunque
        # comparta coordenada con otras (2.3).
        return {**pts[0], "codigo": codigo}

    def estadisticas(self, p, codigo=None):
        """Estadísticas de UNA obra del punto (2.3): `codigo`, o la del punto si se buscó por código."""
        loc = {"utm_norte": p["utm_norte"], "utm_este": p["utm_este"]}
        codigo = codigo or p.get("codigo")
        if codigo:
            loc["codigo_obra"] = codigo
        r = self.post("/puntos/estadisticas", [loc])
        return r[0] if isinstance(r, list) and r else r

    def info(self, p, codigo=None):
        return self.get("/puntos/info", utm_norte=p["utm_norte"], utm_este=p["utm_este"],
                        **({"codigo_obra": codigo} if codigo else {}))

    def cuenca_por_nombre(self, fragmento):
        cuencas = self.get("/cuencas")["cuencas"]
        # Primero el nombre exacto: "choapa" también está en "Costeras entre
        # R.Limari y R.Choapa".
        f = normalizar(fragmento)
        exacta = next((c for c in cuencas if normalizar(c.get("nom_cuenca")) == f), None)
        return exacta or next((c for c in cuencas if f in normalizar(c.get("nom_cuenca"))), None)

    def serie_cuenca(self, cod_cuenca, desde, hasta, pozo=None):
        params = dict(cuenca_identificador=str(cod_cuenca), fecha_inicio=desde, fecha_fin=hasta)
        if pozo is not None:
            params["pozo"] = str(pozo).lower()
        r = self.get("/cuencas/cuenca/series_de_tiempo/caudal", **params)
        return r.get("caudal_por_tiempo", r) if isinstance(r, dict) else r


RESULTADOS = []


def caso(obs, descripcion):
    def deco(fn):
        def correr(api):
            t0 = time.time()
            try:
                estado, evidencia = fn(api)
            except requests.HTTPError as e:
                estado, evidencia = "ERROR", f"HTTP {e.response.status_code} en {e.request.url}"
            except LookupError as e:
                estado, evidencia = "FALLA", str(e)
            except Exception as e:  # noqa: BLE001 - se informa cualquier fallo
                estado, evidencia = "ERROR", f"{type(e).__name__}: {e}"
            RESULTADOS.append({
                "observacion": obs, "caso": descripcion, "estado": estado,
                "evidencia": evidencia, "ms": round((time.time() - t0) * 1000),
            })
            print(f"[{estado:5}] {obs:5} {descripcion}: {evidencia}")
        correr.__name__ = fn.__name__
        CASOS.append(correr)
        return correr
    return deco


CASOS = []


def pasa(cond, evidencia):
    return ("PASA" if cond else "FALLA"), evidencia


# ---------------------------------------------------------------- I. Filtros

@caso("1.2", "Juntas con nombre en el filtro")
def _(api):
    juntas = api.get("/juntas")["juntas"]
    con_nombre = sum(1 for j in juntas if j.get("nombre_junta"))
    return pasa(con_nombre > 0, f"{con_nombre} de {len(juntas)} juntas con nombre; el resto se muestra como código")


@caso("1.5", "OB-0202-591 se dibuja una sola vez")
def _(api):
    n = len(api.puntos_por_codigo("OB-0202-591"))
    return pasa(n == 1, f"{n} marcador(es)")


@caso("1.6", "OB-1501-62 y OB-1501-160 no tienen mediciones")
def _(api):
    n = len(api.puntos_por_codigo("OB-1501-62")) + len(api.puntos_por_codigo("OB-1501-160"))
    return "INFO", f"{n} marcador(es) entre las dos (0 = siguen sin mediciones en las entregas)"


@caso("1.7", "Búsqueda exacta de OB-0202-1")
def _(api):
    pts = api.puntos_por_codigo("OB-0202-1")
    return pasa(len(pts) == 1, f"{len(pts)} resultado(s)")


@caso("1.8", "OB-1102-72 aparece al filtrar por la región de Aysén (11)")
def _(api):
    n_region = len(api.puntos_por_codigo("OB-1102-72", region=11))
    n_total = len(api.puntos_por_codigo("OB-1102-72"))
    return pasa(n_region == 1, f"con región 11: {n_region}; sin filtro: {n_total}")


# ---------------------------------------------- II. Información por punto

@caso("2.3", "El panel es de una obra: OB-0503-2474 y OB-0503-2637 comparten coordenada y no se suman")
def _(api):
    p = api.punto("OB-0503-2474")
    info = api.info(p)  # sin código: la obra principal y todas las de la coordenada
    codigos = info.get("codigos_obra") or []
    est = {c: api.estadisticas(p, c) for c in ("OB-0503-2474", "OB-0503-2637")}
    reg = {c: (e.get("caudal") or {}).get("total_registros") for c, e in est.items()}
    eco = all(e.get("codigo_obra") == c for c, e in est.items())
    principal = info.get("codigo")
    try:
        api.info(p, "OB-9999-1")
        ajena = "una obra ajena no dio error"
    except requests.HTTPError as e:
        ajena = f"obra ajena: HTTP {e.response.status_code}"
    ok = (eco and set(est) <= set(codigos) and None not in reg.values()
          and reg["OB-0503-2474"] != reg["OB-0503-2637"] and "404" in ajena)
    return pasa(ok, f"codigos_obra {codigos}, principal {principal}; registros {reg} "
                    f"(antes el panel daba la suma, 27.501); {ajena}")


@caso("2.3", "OB-0301-550 (MEE: 2.026 registros, prom. 12,16, desv. 9,44; 31-12-2019 a 29-03-2026)")
def _(api):
    e = api.estadisticas(api.punto("OB-0301-550"))
    c = e.get("caudal") or {}
    return "INFO", (f"{e.get('codigo_obra')}: registros {c.get('total_registros')}, promedio {c.get('promedio')}, "
                    f"desv. {c.get('desviacion_estandar')}, {c.get('primera_fecha')} a {c.get('ultima_fecha')} "
                    "(historial completo; MEE cuenta solo el periodo de su revisión)")


@caso("2.3", "OB-0503-2474 (MEE: 12.203 registros, prom. 82,89, máx. 36.201,1; 14-06-2022 a 31-03-2026)")
def _(api):
    e = api.estadisticas(api.punto("OB-0503-2474"))
    c = e.get("caudal") or {}
    return "INFO", (f"{e.get('codigo_obra')}: registros {c.get('total_registros')}, promedio {c.get('promedio')}, "
                    f"máx. {c.get('maximo')}, {c.get('primera_fecha')} a {c.get('ultima_fecha')} "
                    "(historial completo; MEE cuenta solo el periodo de su revisión)")


@caso("2.5", "OB-1102-72: inicio del periodo (MEE tiene datos antes del 23-06-2025)")
def _(api):
    c = api.estadisticas(api.punto("OB-1102-72")).get("caudal") or {}
    return "INFO", f"{c.get('primera_fecha')} a {c.get('ultima_fecha')}; si sigue en 2025-06-23, falta en la entrega"


@caso("2.6", "OB-0303-548: periodo 10-12-2020 a 28-03-2026, sin corrimiento de un día")
def _(api):
    c = api.estadisticas(api.punto("OB-0303-548")).get("caudal") or {}
    return pasa(str(c.get("primera_fecha", "")).startswith("2020-12-10"),
                f"API: {c.get('primera_fecha')} a {c.get('ultima_fecha')} (el frontend ya no resta un día)")


# ------------------------------------------------------ III. Cuenca

@caso("3.1", "Cuenca 73: resumen separado por tipo de extracción")
def _(api):
    r = api.get("/cuencas/stats_por_tipo", cod_cuenca=73)
    sup, sub = r.get("superficial") or {}, r.get("subterranea") or {}
    return pasa(bool(sup) and bool(sub),
                f"superficial {sup.get('caudal_promedio')} L/s, subterránea {sub.get('caudal_promedio')} L/s")


@caso("3.4", "Choapa subterránea: caudal total = promedio × N° de obras")
def _(api):
    c = api.cuenca_por_nombre("rio choapa")
    sub = api.get("/cuencas/stats_por_tipo", cod_cuenca=c["cod_cuenca"]).get("subterranea") or {}
    total, prom, n = sub.get("caudal_total"), sub.get("caudal_promedio"), sub.get("obras_con_datos")
    ok = None not in (total, prom, n) and abs(total - prom * n) <= 0.01 * n
    return pasa(ok, f"total {total} vs {prom} × {n} = {round((prom or 0) * (n or 0), 2)}")


# --------------------------------------------------- IV. Gráficos de cuenca

def _mes(api, fragmento, desde, hasta, pozo=None):
    c = api.cuenca_por_nombre(fragmento)
    if not c:
        raise LookupError(f"no hay cuenca con '{fragmento}'")
    filas = api.serie_cuenca(c["cod_cuenca"], desde, hasta, pozo)
    return c, filas


@caso("4.3", "Queule, nov. 2024: el mínimo del mes es 0")
def _(api):
    c, filas = _mes(api, "rio queule", "2024-11-01", "2024-11-30")
    minimo = min((f.get("caudal_minimo") for f in filas if f.get("caudal_minimo") is not None), default=None)
    return pasa(minimo == 0, f"{c['nom_cuenca']}: mínimo {minimo} en {len(filas)} días")


@caso("4.4", "Queule, nov. 2024: están los días 2 y 3")
def _(api):
    c, filas = _mes(api, "rio queule", "2024-11-01", "2024-11-30")
    dias = sorted(str(f.get("fecha_medicion"))[:10] for f in filas)
    ok = "2024-11-02" in dias and "2024-11-03" in dias
    return pasa(ok, f"días con dato: {', '.join(d[-2:] for d in dias)}")


@caso("4.7", "Top 10 usuarios de la cuenca 57")
def _(api):
    u = api.get("/usuarios/top", cod_cuenca=57).get("usuarios", [])
    return pasa(len(u) == 10, f"{len(u)} usuarios; primero: {u[0]['nombre'] if u else '-'}")


@caso("4.8", "Análisis de SHAC 3")
def _(api):
    r = api.get("/shacs/stats", shac=3)
    s = r.get("estadisticas", r) if isinstance(r, dict) else r
    return "INFO", json.dumps(s, ensure_ascii=False)[:200]


@caso("4.9", "Quebrada de la Concordia subterránea, jul. 2025 (MEE: prom. 3,35, mín. 0, máx. 20,42)")
def _(api):
    c, filas = _mes(api, "quebrada de la concordia", "2025-07-01", "2025-07-31", pozo=True)
    mins = [f["caudal_minimo"] for f in filas if f.get("caudal_minimo") is not None]
    maxs = [f["caudal_maximo"] for f in filas if f.get("caudal_maximo") is not None]
    proms = [f["caudal_promedio"] for f in filas if f.get("caudal_promedio") is not None]
    prom = round(sum(proms) / len(proms), 2) if proms else None
    return "INFO", f"prom. {prom}, mín. {min(mins, default=None)}, máx. {max(maxs, default=None)}"


@caso("4.9", "Río Lluta superficial, ene. 2025 (MEE: prom. 152,22, mín. 0, máx. 429)")
def _(api):
    c, filas = _mes(api, "rio lluta", "2025-01-01", "2025-01-31", pozo=False)
    mins = [f["caudal_minimo"] for f in filas if f.get("caudal_minimo") is not None]
    maxs = [f["caudal_maximo"] for f in filas if f.get("caudal_maximo") is not None]
    proms = [f["caudal_promedio"] for f in filas if f.get("caudal_promedio") is not None]
    prom = round(sum(proms) / len(proms), 2) if proms else None
    return "INFO", f"prom. {prom}, mín. {min(mins, default=None)}, máx. {max(maxs, default=None)}"


# ------------------------------------------------------ VI. Derechos

@caso("6.1/6.2", "OB-0202-1: derechos, titular y tipo")
def _(api):
    p = api.punto("OB-0202-1")
    d = api.get("/puntos/derechos", utm_norte=p["utm_norte"], utm_este=p["utm_este"])
    return pasa(bool(d.get("usuario_obra")),
                f"usuario {d.get('usuario_obra')!r}, tipo {d.get('tipo_derecho_label')}, "
                f"fuente del caudal {(d.get('caudal_autorizado') or {}).get('fuente')}")


@caso("6.3", "OB-0302-93: CPA = 1,5 + 2,5 = 4 L/s")
def _(api):
    p = api.punto("OB-0302-93")
    d = api.get("/puntos/derechos", utm_norte=p["utm_norte"], utm_este=p["utm_este"])
    cat = d.get("catalogo") or {}
    mensual = (d.get("caudal_autorizado") or {}).get("mensual_ls") or {}
    valores = {round(v, 3) for v in mensual.values() if v is not None}
    return pasa(valores == {4.0}, f"{cat.get('n_derechos')} derechos, permanente {cat.get('permanente_ls')}, "
                                  f"eventual {cat.get('eventual_ls')}, mensual {sorted(valores)}")


@caso("6.4", "Extracción anual de 7338160 / 576817")
def _(api):
    r = api.get("/puntos/extraccion_anual", utm_norte=7338160, utm_este=576817)
    filas = r.get("extraccion_anual", [])
    sin_dato = sum(1 for f in filas if f.get("extraccion_litros") is None)
    return "INFO", f"{len(filas)} años, {sin_dato} sin dato (antes del corte: 27 y 15)"


# ------------------------------------------------------ VII. Descarga

@caso("7.1", "Descarga de OB-0202-1: columnas y filas")
def _(api):
    cols = api.get("/mediciones/columnas")
    columnas = cols.get("columnas", cols)
    claves = {c["clave"]: c for c in columnas}
    prev = api.get("/mediciones/preview", codigo_obra="OB-0202-1")
    ok = ("cod_shac" not in claves
          and claves.get("fecha_medicion", {}).get("etiqueta") == "Fecha y hora de medición"
          and claves.get("region", {}).get("tipo") == "texto")
    return pasa(ok, f"{prev.get('total_filas')} filas (antes del corte: 103); sin código SHAC: "
                    f"{'cod_shac' not in claves}; fecha: {claves.get('fecha_medicion', {}).get('etiqueta')!r}")


# ------------------------------------------------- VIII. SHAC y generales

@caso("8.1", "SHAC Cadenas de Marchigüe")
def _(api):
    shacs = api.get("/shacs").get("shacs", [])
    s = next((x for x in shacs if "marchig" in normalizar(x.get("sector_sha"))), None)
    if not s:
        return "ERROR", "no se encontró el SHAC por nombre"
    r = api.get("/shacs/stats", shac=s["cod_sector_sha"])
    return "INFO", f"código {s['cod_sector_sha']}: " + json.dumps(r, ensure_ascii=False)[:220]


@caso("0.3", "OB-1501-168 está en el visualizador")
def _(api):
    n = len(api.puntos_por_codigo("OB-1501-168"))
    return pasa(n == 1, f"{n} marcador(es)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base-url", required=True, help="Raíz de la API, sin /api")
    args = ap.parse_args()

    api = Api(args.base_url)
    print(f"Regresión contra {api.base}\n")
    for correr in CASOS:
        correr(api)

    SALIDA.mkdir(exist_ok=True)
    marca = datetime.now().strftime("%Y-%m-%d_%H%M")
    (SALIDA / f"regresion_{marca}.json").write_text(
        json.dumps({"base_url": api.base, "fecha": marca, "resultados": RESULTADOS,
                    "manuales": MANUALES}, ensure_ascii=False, indent=2), encoding="utf-8")

    md = [f"# Regresión automática: {marca}", "", f"API: `{api.base}`", "",
          "| Obs. | Caso | Estado | Evidencia |", "|---|---|---|---|"]
    md += [f"| {r['observacion']} | {r['caso']} | {r['estado']} | {r['evidencia'].replace('|', '/')} |"
           for r in RESULTADOS]
    md += ["", "## Verificación manual en la interfaz", "", "| Obs. | Qué mirar | Resultado |", "|---|---|---|"]
    md += [f"| {o} | {q} | |" for o, q in MANUALES]
    (SALIDA / f"regresion_{marca}.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    cuenta = {e: sum(1 for r in RESULTADOS if r["estado"] == e) for e in ("PASA", "FALLA", "INFO", "ERROR")}
    print(f"\n{cuenta} — salida en {SALIDA}/regresion_{marca}.{{json,md}}")
    return 1 if cuenta["FALLA"] or cuenta["ERROR"] else 0


if __name__ == "__main__":
    sys.exit(main())
