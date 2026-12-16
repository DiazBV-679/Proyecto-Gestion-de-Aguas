import logging
from datetime import date
from typing import Optional, List, Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from core.database import execute_query
from utils.helpers import safe_round
from utils.obra_punto import (
    LARGO_MAXIMO_CODIGO,
    ORDEN_OBRAS_DEL_PUNTO,
    obra_del_punto,
)
from models.schemas import PuntoResponse, PuntoInfoResponse, UTMLocation
from api.routers.derechos import TIPO_DERECHO_LABELS

router = APIRouter()

MAX_LIMIT = 10000


def filtros_adicionales(
    canal_transmision: Optional[int] = Query(
        None,
        ge=0,
        le=2,
        description="Tipo de transmisión de las mediciones: 0 Online, 1 Archivo, 2 Formulario",
    ),
    tipo_derecho: Optional[int] = Query(
        None,
        ge=1,
        le=2,
        description="Tipo de derecho del extracto: 1 Consuntivo, 2 No consuntivo",
    ),
    habilitada: Optional[bool] = Query(None, description="Obra habilitada (sí/no)"),
    con_derecho: Optional[bool] = Query(
        None,
        description="Con (true) o sin (false) derechos en el catálogo de Derechos Concedidos",
    ),
    parte_junta: Optional[bool] = Query(
        None, description="La obra es parte de una junta de vigilancia"
    ),
    representa_junta: Optional[bool] = Query(
        None, description="La obra representa a una junta de vigilancia"
    ),
    ultima_medicion_desde: Optional[date] = Query(
        None, description="Solo obras con alguna medición desde esta fecha (YYYY-MM-DD)"
    ),
    region: Optional[int] = Query(
        None, description="Región; se repite aquí solo para validar provincia y comuna"
    ),
    provincia: Optional[int] = Query(
        None,
        description=(
            "Código de provincia de la DGA. Es jerárquico (se repite entre regiones): "
            "exige `region`."
        ),
    ),
    comuna: Optional[int] = Query(
        None,
        description=(
            "Código de comuna de la DGA. Es jerárquico (se repite entre provincias): "
            "exige `region` y `provincia`."
        ),
    ),
) -> dict:
    """Filtros que comparten /puntos y /puntos/count. Se leen de api.Obra por código de obra."""
    # Los códigos de la DGA son jerárquicos: un 1 de provincia o de comuna solo significa algo dentro
    # de su región y su provincia. Sin el padre mezclaría obras de distintas partes del país.
    if provincia is not None and region is None:
        raise HTTPException(status_code=400, detail="provincia requiere region")
    if comuna is not None and (region is None or provincia is None):
        raise HTTPException(status_code=400, detail="comuna requiere region y provincia")
    return {
        "canal_transmision": canal_transmision,
        "tipo_derecho": tipo_derecho,
        "habilitada": habilitada,
        "con_derecho": con_derecho,
        "parte_junta": parte_junta,
        "representa_junta": representa_junta,
        "ultima_medicion_desde": ultima_medicion_desde,
        "provincia": provincia,
        "comuna": comuna,
    }


def sql_filtros_adicionales(f: dict) -> tuple[str, list]:
    """
    Condiciones AND para una consulta sobre `dw.Puntos_Mapa pm`. El alias `pm` es
    obligatorio: las condiciones de api.Obra lo usan para casar por código de obra
    (único), no por coordenada, que puede repetirse entre obras.
    """
    # Una llamada directa a la función del endpoint (tests) deja `Depends` sin resolver: sin filtros.
    if not isinstance(f, dict):
        return "", []
    sql, params = "", []

    if f.get("canal_transmision") is not None:
        sql += " AND pm.CANAL_TRANSMISION = ?"
        params.append(f.get("canal_transmision"))
    if f.get("tipo_derecho") is not None:
        sql += " AND pm.TIPO_DERECHO = ?"
        params.append(f.get("tipo_derecho"))
    if f.get("parte_junta") is not None:
        sql += " AND pm.PARTE_JUNTA = ?"
        params.append(1 if f.get("parte_junta") else 0)
    if f.get("representa_junta") is not None:
        sql += " AND pm.REPRESENTA_JUNTA = ?"
        params.append(1 if f.get("representa_junta") else 0)
    # La región ya la filtra el endpoint; aquí solo la provincia y la comuna.
    if f.get("provincia") is not None:
        sql += " AND pm.Provincia = ?"
        params.append(f.get("provincia"))
    if f.get("comuna") is not None:
        sql += " AND pm.Comuna = ?"
        params.append(f.get("comuna"))

    # Lo que Puntos_Mapa no trae sale de api.Obra, en un solo EXISTS.
    cond, cparams = [], []
    if f.get("habilitada") is not None:
        cond.append("ob.habilitada = ?")
        cparams.append(1 if f.get("habilitada") else 0)
    if f.get("con_derecho") is not None:
        cond.append(
            "ob.n_derechos > 0" if f.get("con_derecho") else "ob.n_derechos = 0"
        )
    if f.get("ultima_medicion_desde") is not None:
        cond.append("ob.ultima_medicion >= ?")
        cparams.append(f.get("ultima_medicion_desde"))
    if cond:
        sql += (
            " AND EXISTS (SELECT 1 FROM api.Obra ob WHERE ob.codigo = pm.codigo AND "
            + " AND ".join(cond)
            + ")"
        )
        params.extend(cparams)

    return sql, params


@router.get("/puntos/count", tags=["Puntos de Medición"])
async def get_puntos_count(
    region: Optional[int] = Query(None),
    cod_cuenca: Optional[int] = Query(None),
    cod_subcuenca: Optional[int] = Query(None),
    cod_subsubcuenca: Optional[int] = Query(None),
    filtro_null_subcuenca: Optional[bool] = Query(
        None, description="Si es True, filtra por subcuenca nula"
    ),
    caudal_minimo: Optional[float] = Query(None),
    caudal_maximo: Optional[float] = Query(None),
    pozo: Optional[bool] = Query(None, description="Filtra por pozo subterráneo"),
    codigo_obra: Optional[str] = Query(None, description="Buscar por código de obra"),
    shac: Optional[int] = Query(None, description="Filtrar por código de SHAC"),
    apr: Optional[bool] = Query(None, description="Filtrar por Agua Potable Rural"),
    id_junta: Optional[float] = Query(None, description="Filtrar por ID de Junta"),
    extra: dict = Depends(filtros_adicionales),
):
    """Obtiene el número de puntos únicos desde Puntos_Mapa con filtros"""
    try:
        logging.info("Contando puntos con filtros")

        # dw.Puntos_Mapa trae filas repetidas para un mismo punto (ver /puntos),
        # así que se cuentan pares de coordenadas distintos y no filas.
        # Mismo filtro de coordenadas que /puntos para que ambos totales coincidan.
        count_query = """
        SELECT DISTINCT UTM_Norte, UTM_Este
        FROM dw.Puntos_Mapa pm
        WHERE UTM_Norte IS NOT NULL
          AND UTM_Este IS NOT NULL
        """

        query_params = []

        if region is not None:
            count_query += " AND Region = ?"
            query_params.append(region)

        if cod_cuenca is not None:
            count_query += " AND Cod_Cuenca = ?"
            query_params.append(cod_cuenca)

        # Handle subcuenca filtering logic
        if filtro_null_subcuenca:
            count_query += " AND Cod_Subcuenca IS NULL"
        elif cod_subcuenca is not None:
            count_query += " AND Cod_Subcuenca = ?"
            query_params.append(cod_subcuenca)

        if cod_subsubcuenca is not None:
            count_query += " AND Cod_Subsubcuenca = ?"
            query_params.append(cod_subsubcuenca)

        if caudal_minimo is not None:
            count_query += " AND caudal_promedio >= ?"
            query_params.append(caudal_minimo)

        if caudal_maximo is not None:
            count_query += " AND caudal_promedio <= ?"
            query_params.append(caudal_maximo)

        if pozo is not None:
            count_query += " AND es_pozo_subterraneo = ?"
            query_params.append(1 if pozo else 0)

        if codigo_obra is not None:
            # Búsqueda exacta: con LIKE '%x%' "OB-0202-1" traía también
            # OB-0202-1x, OB-0202-1xx, etc.
            count_query += " AND codigo = ?"
            query_params.append(codigo_obra.strip())

        if shac is not None:
            count_query += " AND COD_SECTOR_SHA = ?"
            query_params.append(shac)

        if apr is not None:
            count_query += " AND APR = ?"
            query_params.append(1 if apr else 0)

        if id_junta is not None:
            count_query += " AND ID_JUNTA = ?"
            query_params.append(id_junta)

        sql_extra, params_extra = sql_filtros_adicionales(extra)
        count_query += sql_extra
        query_params.extend(params_extra)

        count_query = f"SELECT COUNT(*) as total_puntos_unicos FROM ({count_query}) AS puntos_unicos"

        logging.info(f"Ejecutando query count: {count_query}")
        results = await execute_query(count_query, query_params)

        total_puntos = results[0]["total_puntos_unicos"] if results else 0

        response = {
            "total_puntos_unicos": total_puntos,
            "filtros_aplicados": {
                "region": region,
                "cod_cuenca": cod_cuenca,
                "cod_subcuenca": cod_subcuenca,
                "cod_subsubcuenca": cod_subsubcuenca,
                "filtro_null_subcuenca": filtro_null_subcuenca,
                "caudal_minimo": caudal_minimo,
                "caudal_maximo": caudal_maximo,
                "pozo": pozo,
                "codigo_obra": codigo_obra,
                "shac": shac,
                "apr": apr,
                "id_junta": id_junta,
                **{
                    k: (v.isoformat() if isinstance(v, date) else v)
                    for k, v in (extra if isinstance(extra, dict) else {}).items()
                },
            },
        }

        logging.info(f"Total puntos únicos encontrados: {total_puntos}")
        return response

    except Exception as e:
        logging.error(f"Error in get_puntos_count: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/puntos",
    tags=["Puntos de Medición"],
    response_model=List[PuntoResponse],
    summary="Obtener puntos de medición",
    description="Obtiene la lista de puntos de medición con coordenadas UTM e indicador de pozo subterráneo. Soporta filtros por región, cuenca, subcuenca, caudal y más.",
)
async def get_puntos(
    region: Optional[int] = Query(
        None, description="Código de región (ej: 15 para Arica y Parinacota)"
    ),
    cod_cuenca: Optional[int] = Query(None, description="Código de cuenca"),
    cod_subcuenca: Optional[int] = Query(None, description="Código de subcuenca"),
    cod_subsubcuenca: Optional[int] = Query(None, description="Código de subsubcuenca"),
    filtro_null_subcuenca: Optional[bool] = Query(
        None,
        description="Si es True, filtra por subcuenca nula. Ignora 'cod_subcuenca' si es True.",
    ),
    caudal_minimo: Optional[float] = Query(
        None, description="Caudal promedio mínimo (l/s)"
    ),
    caudal_maximo: Optional[float] = Query(
        None, description="Caudal promedio máximo (l/s)"
    ),
    limit: Optional[int] = Query(120, description="Número máximo de puntos a retornar"),
    pozo: Optional[bool] = Query(None, description="Filtra por pozo subterráneo"),
    codigo_obra: Optional[str] = Query(None, description="Buscar por código de obra"),
    shac: Optional[int] = Query(None, description="Filtrar por código de SHAC"),
    apr: Optional[bool] = Query(None, description="Filtrar por Agua Potable Rural"),
    id_junta: Optional[float] = Query(None, description="Filtrar por ID de Junta"),
    orden_caudal: Optional[Literal["min", "max"]] = Query(
        None,
        description=(
            "Qué puntos entran cuando hay más que el límite: 'max' los de mayor "
            "caudal promedio, 'min' los de menor. Sin él, el orden no está definido."
        ),
    ),
    extra: dict = Depends(filtros_adicionales),
):
    """Obtiene puntos desde la tabla pre-agregada Puntos_Mapa con filtros"""
    try:
        logging.info(
            f"Parametros recibidos en /puntos: region={region}, cod_cuenca={cod_cuenca}, cod_subcuenca={cod_subcuenca}"
        )

        puntos_query = """
        SELECT
            UTM_Norte,
            UTM_Este,
            Huso,
            es_pozo_subterraneo,
            Cod_Subsubcuenca,
            COD_SECTOR_SHA,
            SECTOR_SHA,
            APR,
            ID_JUNTA,
            caudal_promedio,
            -- Válida si alguna obra de esa coordenada lo es (api.Obra.coordenada_valida,
            -- calculada por scripts/georreferenciar_obras.py). Se informa, no se filtra:
            -- una obra con coordenada mala debe seguir saliendo en búsquedas y conteos.
            CASE WHEN EXISTS (
                SELECT 1 FROM api.Obra ob
                WHERE ob.utm_norte = pm.UTM_Norte AND ob.utm_este = pm.UTM_Este
                  AND ob.coordenada_valida = 1
            ) THEN 1 ELSE 0 END AS coordenada_valida,
            -- dw.Puntos_Mapa está agregada por (punto, CANAL_TRANSMISION), no por
            -- punto: el 21% de los puntos tiene más de una fila y el mapa dibujaba
            -- un marcador por canal. Los campos que devuelve este endpoint son
            -- idénticos entre canales, así que basta con quedarse con una fila;
            -- se elige la del canal con más mediciones para que sea determinista.
            ROW_NUMBER() OVER (
                PARTITION BY UTM_Norte, UTM_Este
                ORDER BY n_mediciones DESC, CANAL_TRANSMISION
            ) AS rn
        FROM dw.Puntos_Mapa pm
        WHERE UTM_Norte IS NOT NULL
          AND UTM_Este IS NOT NULL
        """

        query_params = []

        if region is not None:
            puntos_query += " AND Region = ?"
            query_params.append(region)

        if cod_cuenca is not None:
            puntos_query += " AND Cod_Cuenca = ?"
            query_params.append(cod_cuenca)

        # Handle subcuenca filtering logic
        if filtro_null_subcuenca:
            puntos_query += " AND Cod_Subcuenca IS NULL"
        elif cod_subcuenca is not None:
            puntos_query += " AND Cod_Subcuenca = ?"
            query_params.append(cod_subcuenca)

        if cod_subsubcuenca is not None:
            puntos_query += " AND Cod_Subsubcuenca = ?"
            query_params.append(cod_subsubcuenca)

        if caudal_minimo is not None:
            puntos_query += " AND caudal_promedio >= ?"
            query_params.append(caudal_minimo)

        if caudal_maximo is not None:
            puntos_query += " AND caudal_promedio <= ?"
            query_params.append(caudal_maximo)

        if pozo is not None:
            puntos_query += " AND es_pozo_subterraneo = ?"
            query_params.append(1 if pozo else 0)

        if codigo_obra is not None:
            # Búsqueda exacta: con LIKE '%x%' "OB-0202-1" traía 15 puntos
            # (OB-0202-1, -10, -100, -304...). La DGA pide coincidencia exacta.
            puntos_query += " AND codigo = ?"
            query_params.append(codigo_obra.strip())

        if shac is not None:
            puntos_query += " AND COD_SECTOR_SHA = ?"
            query_params.append(shac)

        if apr is not None:
            puntos_query += " AND APR = ?"
            query_params.append(1 if apr else 0)

        if id_junta is not None:
            puntos_query += " AND ID_JUNTA = ?"
            query_params.append(id_junta)

        sql_extra, params_extra = sql_filtros_adicionales(extra)
        puntos_query += sql_extra
        query_params.extend(params_extra)

        # Se queda una sola fila por par de coordenadas (rn = 1) y recién ahí
        # se aplica el límite, para no gastar cupo en filas repetidas.
        columnas = (
            "UTM_Norte, UTM_Este, Huso, es_pozo_subterraneo, "
            "Cod_Subsubcuenca, SECTOR_SHA, APR, ID_JUNTA, coordenada_valida"
        )

        # Apply limit (clamped to safe range; int coerced by FastAPI)
        top = ""
        if limit is not None:
            safe_limit = max(1, min(int(limit), MAX_LIMIT))
            top = f"TOP {safe_limit} "

        # El límite se aplicaba con TOP sin ORDER BY: cuando la selección tenía
        # más obras que el límite, cuáles se mostraban no estaba definido, y los
        # botones "Ordenar por caudal" del frontend no llegaban a la API
        # (observaciones 1.10 y 1.11, sept. 2026). Los puntos sin caudal van al
        # final en los dos sentidos.
        orden = ""
        if orden_caudal is not None:
            sentido = "DESC" if orden_caudal == "max" else "ASC"
            orden = (
                " ORDER BY CASE WHEN caudal_promedio IS NULL THEN 1 ELSE 0 END, "
                f"caudal_promedio {sentido}, UTM_Norte, UTM_Este"
            )

        puntos_query = (
            f"SELECT {top}{columnas} "
            f"FROM ({puntos_query}) AS puntos_numerados "
            f"WHERE rn = 1{orden}"
        )

        logging.info(f"Ejecutando query desde Puntos_Mapa: {puntos_query}")
        puntos = await execute_query(puntos_query, query_params)

        logging.info(f"Se obtuvieron {len(puntos)} puntos desde Puntos_Mapa")

        # Build response
        puntos_out = []

        for punto in puntos:
            puntos_out.append(
                {
                    "utm_norte": punto["UTM_Norte"],
                    "utm_este": punto["UTM_Este"],
                    "huso": punto["Huso"],
                    "es_pozo_subterraneo": bool(punto.get("es_pozo_subterraneo", 0)),
                    "cod_subsubcuenca": punto.get("Cod_Subsubcuenca"),
                    "sector_sha": punto.get("SECTOR_SHA"),
                    "apr": (
                        bool(punto.get("APR", 0))
                        if punto.get("APR") is not None
                        else None
                    ),
                    "id_junta": punto.get("ID_JUNTA"),
                    "coordenada_valida": bool(punto.get("coordenada_valida", 1)),
                }
            )

        logging.info(f"Retornando {len(puntos_out)} puntos")
        return puntos_out

    except Exception as e:
        logging.error(f"Error en get_puntos: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/puntos/info",
    tags=["Puntos de Medición"],
    response_model=PuntoInfoResponse,
    summary="Información detallada de un punto",
    description="Obtiene información detallada de un punto de medición específico incluyendo cuenca, subcuenca y estadísticas de caudal. Requiere coordenadas UTM Norte y Este.",
)
async def get_punto_info(
    utm_norte: int = Query(
        ..., description="Coordenada UTM Norte en metros", example=6300000
    ),
    utm_este: int = Query(
        ..., description="Coordenada UTM Este en metros", example=350000
    ),
    codigo_obra: Optional[str] = Query(
        None,
        max_length=LARGO_MAXIMO_CODIGO,
        description=(
            "Obra de la coordenada que se quiere ver. Sin él, la obra principal del "
            "punto (la de más mediciones). Ver `codigos_obra`."
        ),
    ),
):
    """Datos de UNA obra de la coordenada (observación 2.3).

    Antes mezclaba obras: `codigo` salía de la fila de Puntos_Mapa con más
    mediciones (un canal de una obra), los atributos descriptivos de la obra de
    menor id_obra, y el caudal y las mediciones sumaban todas las obras del
    punto. Ahora todo sale de la misma obra de api.Obra, y `codigos_obra` lista
    las de la coordenada para elegir otra.
    """
    try:
        logging.info(
            f"Obteniendo info detallada para punto: UTM_Norte={utm_norte}, "
            f"UTM_Este={utm_este}, codigo_obra={codigo_obra}"
        )

        # Sin columnas de contacto del titular (PREGUNTAS-OSCAR.md §5).
        o = await obra_del_punto(
            execute_query,
            utm_norte,
            utm_este,
            codigo_obra,
            columnas="""
                id_obra, codigo, id_med_obr, nombre_obra, tipo_obra, naturaleza,
                es_pozo_subterraneo, huso_resuelto,
                cod_region, cod_provincia, cod_comuna,
                cod_cuenca, nom_cuenca, cod_subcuenca, nom_subcuenca,
                cod_subsubcuenca, nom_subsubcuenca, cod_sector_sha, sector_sha,
                nom_acuifero, nom_fuente_superficial, nombre_fuente,
                id_junta, nombre_junta, parte_junta, representa_junta, apr,
                extrae_canal, nombre_canal, habilitada, estado_obra,
                n_titulares, rut_titular_principal, titular_principal,
                tipo_derecho,
                n_mediciones, caudal_n, caudal_suma, altura_n, nivel_n,
                primera_medicion, ultima_medicion
            """,
        )
        id_obra = o["id_obra"]

        # Todas las obras de la coordenada, en el orden que define la principal.
        codigos = await execute_query(
            f"SELECT codigo FROM api.Obra WHERE utm_norte = ? AND utm_este = ? "
            f"{ORDEN_OBRAS_DEL_PUNTO}",
            [utm_norte, utm_este],
        )

        # Vías por las que transmite la obra; el canal "principal" es el de más
        # mediciones, como antes.
        canales_filas = await execute_query(
            "SELECT canal_transmision, n_mediciones FROM api.Obra_Canal "
            "WHERE id_obra = ? ORDER BY n_mediciones DESC, canal_transmision",
            [id_obra],
        )
        canales = sorted(
            {
                int(r["canal_transmision"])
                for r in canales_filas
                if r.get("canal_transmision") is not None
            }
        )
        canal_principal = (
            int(canales_filas[0]["canal_transmision"])
            if canales_filas and canales_filas[0].get("canal_transmision") is not None
            else None
        )

        # Ejercicio de los derechos del catálogo (ej. "Permanente y Continuo").
        # Una obra puede tener varios derechos con ejercicios distintos.
        ejercicios_rows = await execute_query(
            """
            SELECT DISTINCT ejercicio
            FROM api.v_Obra_Derecho
            WHERE id_obra = ? AND ejercicio IS NOT NULL
            """,
            [id_obra],
        )
        ejercicios = sorted(
            {r["ejercicio"].strip() for r in ejercicios_rows if r["ejercicio"].strip()}
        )

        def _bool(v):
            return bool(v) if v is not None else None

        def _iso(v):
            return v.isoformat() if v is not None else None

        caudal_n = o.get("caudal_n") or 0
        caudal_promedio = (
            o["caudal_suma"] / caudal_n
            if caudal_n and o.get("caudal_suma") is not None
            else None
        )

        response = {
            "utm_norte": utm_norte,
            "utm_este": utm_este,
            "huso": int(o["huso_resuelto"]) if o.get("huso_resuelto") is not None else None,
            "es_pozo_subterraneo": bool(o.get("es_pozo_subterraneo") or 0),
            "codigo": o.get("codigo"),
            "cod_cuenca": o.get("cod_cuenca"),
            "cod_subcuenca": o.get("cod_subcuenca"),
            "cod_subsubcuenca": o.get("cod_subsubcuenca"),
            "nombre_cuenca": o.get("nom_cuenca"),
            "nombre_subcuenca": o.get("nom_subcuenca"),
            "nombre_subsubcuenca": o.get("nom_subsubcuenca"),
            "caudal_promedio": safe_round(caudal_promedio),
            "n_mediciones": o.get("n_mediciones") or 0,
            "sector_sha": o.get("sector_sha"),
            # El nombre no alcanza para abrir el analisis del sector: el panel
            # y /shacs/stats filtran por COD_SECTOR_SHA.
            "cod_sector_sha": o.get("cod_sector_sha"),
            "apr": _bool(o.get("apr")),
            "id_junta": o.get("id_junta"),
            # NULL en las regiones sin catálogo de juntas.
            "nombre_junta": o.get("nombre_junta"),
            "parte_junta": _bool(o.get("parte_junta")),
            "representa_junta": _bool(o.get("representa_junta")),
            # Se mantiene el canal con más mediciones por compatibilidad, y se
            # agrega la lista completa: una obra puede transmitir por varias vías.
            "canal_transmision": canal_principal,
            "canales_transmision": canales,
            "codigos_obra": [r["codigo"] for r in codigos],
            "nombre_obra": o.get("nombre_obra"),
            "id_med_obr": o.get("id_med_obr"),
            "tipo_obra": o.get("tipo_obra"),
            "naturaleza": o.get("naturaleza"),
            "cod_region": o.get("cod_region"),
            "cod_provincia": o.get("cod_provincia"),
            "cod_comuna": o.get("cod_comuna"),
            "nom_acuifero": o.get("nom_acuifero"),
            "nom_fuente_superficial": o.get("nom_fuente_superficial"),
            "nombre_fuente": o.get("nombre_fuente"),
            "extrae_canal": _bool(o.get("extrae_canal")),
            "nombre_canal": o.get("nombre_canal"),
            "habilitada": _bool(o.get("habilitada")),
            "estado_obra": o.get("estado_obra"),
            "n_titulares": o.get("n_titulares"),
            "rut_titular_principal": o.get("rut_titular_principal"),
            "titular_principal": o.get("titular_principal"),
            "tipo_derecho": o.get("tipo_derecho"),
            "tipo_derecho_label": (
                None
                if o.get("tipo_derecho") is None
                else TIPO_DERECHO_LABELS.get(o["tipo_derecho"], "Desconocido")
            ),
            "ejercicios_derecho": ejercicios,
            "n_mediciones_caudal": o.get("caudal_n"),
            "n_mediciones_altura": o.get("altura_n"),
            "n_mediciones_nivel": o.get("nivel_n"),
            "primera_medicion": _iso(o.get("primera_medicion")),
            "ultima_medicion": _iso(o.get("ultima_medicion")),
        }

        logging.info(
            f"Info detallada obtenida para punto {utm_norte}/{utm_este} ({o.get('codigo')})"
        )
        return response

    except HTTPException as e:
        raise e
    except Exception as e:
        logging.error(f"Error en get_punto_info: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail={"error": str(e)})


# Métricas del análisis de un punto: (prefijo de columna en api.Obra/Obra_Dia,
# clave en la respuesta).
_METRICAS_PUNTO = [
    ("caudal", "caudal"),
    ("altura", "altura_limnimetrica"),
    ("nivel", "nivel_freatico"),
]


def _combinar_obras(filas: List[dict], prefijo: str) -> Optional[dict]:
    """Combina los agregados de las obras de un punto en uno solo.

    api.Obra guarda, por obra, n, suma, M2 = Σ(x − media)², mínimo y máximo
    sobre TODAS las mediciones. Para varias obras en la misma coordenada, el
    M2 conjunto sale con la fórmula de Chan (ver 06_api.sql):
        M2 = Σ M2_i + Σ n_i·media_i² − (Σ suma_i)² / Σ n_i
    """
    obras = [f for f in filas if (f.get(f"{prefijo}_n") or 0) > 0]
    if not obras:
        return None
    n = sum(f[f"{prefijo}_n"] for f in obras)
    suma = sum(f[f"{prefijo}_suma"] or 0 for f in obras)
    m2 = (
        sum(f[f"{prefijo}_m2"] or 0 for f in obras)
        + sum((f[f"{prefijo}_suma"] or 0) ** 2 / f[f"{prefijo}_n"] for f in obras)
        - suma**2 / n
    )
    # max(…, 0): el redondeo puede dejar -1e-12 cuando la varianza real es 0
    desv = (max(m2, 0) / (n - 1)) ** 0.5 if n > 1 else None
    minimos = [
        f[f"{prefijo}_min"] for f in obras if f.get(f"{prefijo}_min") is not None
    ]
    maximos = [
        f[f"{prefijo}_max"] for f in obras if f.get(f"{prefijo}_max") is not None
    ]
    return {
        "total_registros": n,
        "promedio": safe_round(suma / n),
        "minimo": safe_round(min(minimos)) if minimos else None,
        "maximo": safe_round(max(maximos)) if maximos else None,
        "desviacion_estandar": safe_round(desv),
    }


async def _estadisticas_punto(
    utm_norte: int, utm_este: int, codigo_obra: Optional[str] = None
) -> dict:
    """Estadísticas del Análisis del punto, sobre las MEDICIONES y no sobre días.

    Antes salían de dw.Series_Tiempo, que tiene una fila por día con la media
    diaria: "Total de registros" contaba días, y promedio, desviación, mínimo y
    máximo eran de las medias diarias. Por eso no cuadraban con el software
    MEE (observación 2.3, sept. 2026: OB-0301-550 mostraba 1.366 registros
    contra 2.026 y una desviación de 94,13 contra 9,44). Ahora salen de los
    agregados de api.Obra, que cubren cada medición válida (las anuladas por
    etl.Regla quedan fuera, como pidió la DGA en la 0.2).
    """
    columnas = ", ".join(
        f"{p}_n, {p}_suma, {p}_m2, {p}_min, {p}_max" for p, _ in _METRICAS_PUNTO
    )
    # Una sola obra: la pedida o la principal del punto (observación 2.3,
    # revisión de noviembre). Antes se combinaban todas las obras de la
    # coordenada y OB-0503-2474 sumaba los registros de OB-0503-2637.
    respuesta = {"utm_norte": utm_norte, "utm_este": utm_este}
    try:
        obra = await obra_del_punto(
            execute_query, utm_norte, utm_este, codigo_obra,
            columnas=f"id_obra, codigo, {columnas}",
        )
    except HTTPException:
        if codigo_obra:
            raise
        return respuesta
    obras = [obra]
    respuesta["codigo_obra"] = obra.get("codigo")

    # Primer y último día con dato de cada métrica: seek por la PK
    # (id_obra, fecha) de api.Obra_Dia.
    marcas = ", ".join("?" for _ in obras)
    fechas_sql = ", ".join(
        f"MIN(CASE WHEN {p}_n > 0 THEN fecha END) AS {p}_primera, "
        f"MAX(CASE WHEN {p}_n > 0 THEN fecha END) AS {p}_ultima"
        for p, _ in _METRICAS_PUNTO
    )
    fechas = await execute_query(
        f"SELECT {fechas_sql} FROM api.Obra_Dia WHERE id_obra IN ({marcas})",
        [o["id_obra"] for o in obras],
    )
    fechas = fechas[0] if fechas else {}

    for prefijo, clave in _METRICAS_PUNTO:
        stats = _combinar_obras(obras, prefijo)
        if stats is None:
            continue
        primera, ultima = (
            fechas.get(f"{prefijo}_primera"),
            fechas.get(f"{prefijo}_ultima"),
        )
        stats["primera_fecha"] = str(primera) if primera else None
        stats["ultima_fecha"] = str(ultima) if ultima else None
        respuesta[clave] = stats
    return respuesta


@router.post("/puntos/estadisticas", tags=["Puntos de Medición"])
async def get_point_statistics(locations: List[UTMLocation]):
    """Obtiene estadísticas de caudal para uno o varios puntos UTM específicos"""
    try:
        if not locations:
            raise HTTPException(
                status_code=400, detail="Debe proporcionar al menos una coordenada UTM"
            )

        if len(locations) == 1:
            # Single location analysis
            loc = locations[0]
            return [
                await _estadisticas_punto(
                    loc.utm_norte, loc.utm_este, loc.codigo_obra
                )
            ]
        else:
            # Multiple locations analysis
            coords_conditions = " OR ".join(
                ["(UTM_Norte = ? AND UTM_Este = ?)" for _ in locations]
            )
            coords_params = []
            for loc in locations:
                coords_params.extend([loc.utm_norte, loc.utm_este])

            multi_stats_query = f"""
            SELECT
                COUNT(*) as count,
                AVG(CAST(CAUDAL AS FLOAT)) as avg_caudal,
                MIN(CAST(CAUDAL AS FLOAT)) as min_caudal,
                MAX(CAST(CAUDAL AS FLOAT)) as max_caudal,
                STDEV(CAST(CAUDAL AS FLOAT)) as std_caudal
            FROM dw.Series_Tiempo
            WHERE ({coords_conditions})
            AND CAUDAL IS NOT NULL
            """

            results = await execute_query(multi_stats_query, coords_params)
            result = results[0] if results else {}

            return [
                {
                    "puntos_consultados": len(locations),
                    "total_registros_con_caudal": result.get("count", 0),
                    "caudal_promedio": safe_round(result.get("avg_caudal")),
                    "caudal_minimo": safe_round(result.get("min_caudal")),
                    "caudal_maximo": safe_round(result.get("max_caudal")),
                    "desviacion_estandar_caudal": safe_round(result.get("std_caudal")),
                }
            ]

    except Exception as e:
        logging.error(f"Error in get_point_statistics: {e}")
        raise HTTPException(status_code=500, detail={"error": str(e)})
