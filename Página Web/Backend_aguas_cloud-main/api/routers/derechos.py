import logging
from typing import Optional
from fastapi import APIRouter, HTTPException, Query
from core.database import execute_query
from utils.obra_punto import LARGO_MAXIMO_CODIGO, obra_del_punto

router = APIRouter()

TIPO_DERECHO_LABELS = {
    1: "Consuntivo",
    2: "No Consuntivo",
}

MESES = [
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
]

COLUMNAS_CAUDAL_CUENCAS = [f"caudal_{m}_sum" for m in MESES]


def _suma_o_none(valores):
    """Suma ignorando NULL; NULL si no hay ningún valor (≠ 0 L/s autorizados)."""
    presentes = [v for v in valores if v is not None]
    return sum(presentes) if presentes else None


def _resumir_catalogo(filas):
    """Agrega los derechos del catálogo de un punto (una o más obras).

    Permanente y eventual se suman por separado: un derecho eventual solo se
    ejerce cuando hay excedentes, así que el total es un máximo, no lo que la
    obra tiene asegurado. Los no volumétricos (acciones, regadores) traen
    factor NULL: se cuentan y se listan, pero no entran en ninguna suma.
    """
    if not filas:
        return None

    def mensual(es_permanente):
        return {
            mes: _suma_o_none(
                f.get(f"q_{mes}_ls")
                for f in filas
                if bool(f.get("es_permanente")) == es_permanente
            )
            for mes in MESES
        }

    return {
        "n_derechos": len(filas),
        "n_no_volumetricos": sum(1 for f in filas if f.get("factor_ls") is None),
        "permanente_ls": _suma_o_none(
            f.get("caudal_anual_promedio_ls") for f in filas if f.get("es_permanente")
        ),
        "eventual_ls": _suma_o_none(
            f.get("caudal_anual_promedio_ls") for f in filas if not f.get("es_permanente")
        ),
        "mensual_permanente_ls": mensual(True),
        "mensual_eventual_ls": mensual(False),
        "ejercicios": sorted({f["ejercicio"] for f in filas if f.get("ejercicio")}),
        "derechos": [
            {
                "codigo_expediente": f.get("codigo_expediente"),
                "ejercicio": f.get("ejercicio"),
                "unidad_origen": f.get("unidad_origen"),
                "caudal_anual_promedio": f.get("caudal_anual_promedio"),
                "caudal_anual_promedio_ls": f.get("caudal_anual_promedio_ls"),
            }
            for f in filas
        ],
    }


def _caudal_autorizado(catalogo, extracto_mensual):
    """Caudal autorizado mensual que grafica el visualizador (observación 6.3).

    La fuente oficial es el catálogo de Derechos Concedidos. El extracto que
    viene en cada medición queda solo de respaldo para las obras que el
    catálogo no trae, y la respuesta dice cuál se usó.
    """
    if catalogo:
        mensual = {
            mes: _suma_o_none(
                [catalogo["mensual_permanente_ls"][mes], catalogo["mensual_eventual_ls"][mes]]
            )
            for mes in MESES
        }
        if any(v is not None for v in mensual.values()):
            return {"fuente": "catalogo", "mensual_ls": mensual}
    if any(v is not None for v in extracto_mensual.values()):
        return {"fuente": "extracto", "mensual_ls": extracto_mensual}
    return {"fuente": None, "mensual_ls": {m: None for m in MESES}}


@router.get(
    "/puntos/derechos",
    tags=["Derechos de Agua"],
    summary="Derechos de agua de un punto",
    description=(
        "Devuelve el tipo de derecho, el titular, el extracto de derecho que traen las "
        "mediciones y los derechos del catálogo de Derechos Concedidos (fuente oficial "
        "del caudal autorizado) para un punto (UTM)."
    ),
)
async def get_punto_derechos(
    utm_norte: int = Query(..., description="Coordenada UTM Norte"),
    utm_este: int = Query(..., description="Coordenada UTM Este"),
    codigo_obra: Optional[str] = Query(
        None,
        max_length=LARGO_MAXIMO_CODIGO,
        description=(
            "Obra de la coordenada. Sin él, la obra principal del punto (la de más "
            "mediciones), la misma de /puntos/info."
        ),
    ),
):
    # Una coordenada puede agrupar más de una obra (§2.2 de DISENO-DESTINO).
    # Hasta la revisión de noviembre se leían todas y el catálogo sumaba los
    # derechos de las obras vecinas; ahora es UNA obra, la que muestra el
    # panel (observación 2.3, utils/obra_punto.py). El titular es su titular
    # principal, el registrado primero (revisión DGA de la 6.1, en 06_api.sql).
    cols_extracto = ", ".join(f"caudal_{m}" for m in MESES)
    cols_catalogo = ", ".join(f"v.q_{m}_ls" for m in MESES)
    query_catalogo = f"""
    SELECT v.id_obra, v.codigo_expediente, v.ejercicio, v.es_permanente,
           v.unidad_origen, v.factor_ls, v.caudal_anual_promedio,
           v.caudal_anual_promedio_ls, {cols_catalogo}
    FROM api.v_Obra_Derecho v
    WHERE v.id_obra = ?
    ORDER BY v.es_permanente DESC, v.codigo_expediente
    """

    try:
        obra = await obra_del_punto(
            execute_query,
            utm_norte,
            utm_este,
            codigo_obra,
            columnas=(
                "id_obra, codigo, tipo_derecho, volumen_anual, "
                f"{cols_extracto}, titular_principal, primera_medicion"
            ),
        )
        obras = [obra]
        catalogo_filas = await execute_query(query_catalogo, params=[obra["id_obra"]])
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error get_punto_derechos: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail={"error": str(e)})

    def tiene_extracto(o):
        return o.get("volumen_anual") is not None or any(
            o.get(f"caudal_{m}") is not None for m in MESES
        )

    con_tipo = next((o for o in obras if o.get("tipo_derecho") is not None), None)
    con_extracto = next(
        (o for o in obras if o.get("tipo_derecho") is not None and tiene_extracto(o)),
        next((o for o in obras if tiene_extracto(o)), None),
    )
    catalogo = _resumir_catalogo(catalogo_filas)

    if con_tipo is None and con_extracto is None and catalogo is None:
        raise HTTPException(
            status_code=404, detail="No se encontraron derechos para este punto"
        )

    tipo = con_tipo.get("tipo_derecho") if con_tipo else None
    extracto_mensual = {
        mes: (con_extracto.get(f"caudal_{mes}") if con_extracto else None) for mes in MESES
    }
    usuario = next(
        (
            o["titular_principal"].strip()
            for o in obras
            if o.get("titular_principal") and o["titular_principal"].strip()
        ),
        None,
    )

    return {
        "usuario_obra": usuario,
        "tipo_derecho": tipo,
        # Sin dato ≠ código no reconocido. El catálogo no trae el tipo
        # (consuntivo o no), solo la modalidad de ejercicio: va aparte en
        # catalogo.ejercicios y no se mezcla con este campo.
        "tipo_derecho_label": (
            "No informado"
            if tipo is None
            else TIPO_DERECHO_LABELS.get(tipo, "Desconocido")
        ),
        # Extracto de derecho que traen las mediciones; se mantiene por
        # compatibilidad y como respaldo de las obras fuera del catálogo.
        "volumen_anual": con_extracto.get("volumen_anual") if con_extracto else None,
        "caudal_mensual": extracto_mensual,
        "catalogo": catalogo,
        "caudal_autorizado": _caudal_autorizado(catalogo, extracto_mensual),
        "origen_datos": "api",
    }


def _build_cuenca_stats_query(where_clause: str) -> str:
    sums = ",\n    ".join(
        f"SUM(ISNULL({col}, 0)) AS {col}" for col in COLUMNAS_CAUDAL_CUENCAS
    )
    return f"""
    SELECT
        SUM(ISNULL(puntos_con_derechos, 0)) AS puntos_con_derechos,
        SUM(ISNULL(volumen_anual_total, 0)) AS volumen_anual_total,
        {sums}
    FROM dw.Cuenca_Stats
    WHERE {where_clause}
    """


@router.get(
    "/cuencas/derechos",
    tags=["Derechos de Agua"],
    summary="Derechos agregados de una cuenca",
)
async def get_cuenca_derechos(
    cod_cuenca: int = Query(..., description="Código de cuenca"),
):
    query = _build_cuenca_stats_query("Cod_Cuenca = ?")
    try:
        rows = await execute_query(query, params=[cod_cuenca], use_cache=False)
    except Exception as e:
        logging.error(f"Error get_cuenca_derechos: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail={"error": str(e)})

    if not rows or rows[0].get("puntos_con_derechos") == 0:
        return {
            "puntos_con_derechos": 0,
            "volumen_anual_total": 0,
            "caudal_mensual_suma": {m: 0 for m in MESES},
        }

    row = rows[0]
    return {
        "puntos_con_derechos": row.get("puntos_con_derechos", 0),
        "volumen_anual_total": row.get("volumen_anual_total", 0),
        "caudal_mensual_suma": {
            mes: row.get(col, 0) for mes, col in zip(MESES, COLUMNAS_CAUDAL_CUENCAS)
        },
    }


@router.get(
    "/subcuencas/derechos",
    tags=["Derechos de Agua"],
    summary="Derechos agregados de una subcuenca",
)
async def get_subcuenca_derechos(
    cod_cuenca: int = Query(..., description="Código de cuenca"),
    cod_subcuenca: int = Query(..., description="Código de subcuenca"),
):
    query = _build_cuenca_stats_query("Cod_Cuenca = ? AND Cod_Subcuenca = ?")
    try:
        rows = await execute_query(
            query, params=[cod_cuenca, cod_subcuenca], use_cache=False
        )
    except Exception as e:
        logging.error(f"Error get_subcuenca_derechos: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail={"error": str(e)})

    if not rows or rows[0].get("puntos_con_derechos") == 0:
        return {
            "puntos_con_derechos": 0,
            "volumen_anual_total": 0,
            "caudal_mensual_suma": {m: 0 for m in MESES},
        }

    row = rows[0]
    return {
        "puntos_con_derechos": row.get("puntos_con_derechos", 0),
        "volumen_anual_total": row.get("volumen_anual_total", 0),
        "caudal_mensual_suma": {
            mes: row.get(col, 0) for mes, col in zip(MESES, COLUMNAS_CAUDAL_CUENCAS)
        },
    }
