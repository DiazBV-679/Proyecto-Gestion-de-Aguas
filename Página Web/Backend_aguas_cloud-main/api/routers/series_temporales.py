import logging
from typing import Optional
from fastapi import APIRouter, HTTPException, Query
from core.database import execute_query
from utils.obra_punto import LARGO_MAXIMO_CODIGO, obra_del_punto

router = APIRouter()


@router.get(
    "/cuencas/cuenca/series_de_tiempo/caudal",
    tags=["Series Temporales"],
    summary="Serie temporal de caudal por cuenca",
)
async def get_caudal_por_tiempo_por_cuenca(
    cuenca_identificador: str = Query(
        ..., description="Código numérico o nombre de la cuenca", example="101"
    ),
    fecha_inicio: Optional[str] = Query(
        None, description="Fecha de inicio en formato YYYY-MM-DD", example="2023-01-01"
    ),
    fecha_fin: Optional[str] = Query(
        None, description="Fecha de fin en formato YYYY-MM-DD", example="2023-12-31"
    ),
    pozo: Optional[bool] = Query(
        None,
        description="Filtrar por tipo de extracción: True (subterránea), False (superficial)",
    ),
):
    try:
        if cuenca_identificador.isdigit():
            subquery_filter = "s.COD_CUENCA = ?"
            params = [int(cuenca_identificador)]
        else:
            subquery_filter = "s.NOM_CUENCA = ?"
            params = [cuenca_identificador]

        join_puntos = (
            "INNER JOIN dw.Puntos_Mapa p ON s.UTM_NORTE = p.UTM_Norte AND s.UTM_ESTE = p.UTM_Este"
            if pozo is not None
            else ""
        )

        query = f"""
        SELECT 
            s.FECHA_MEDICION AS fecha_medicion, 
            AVG(CAST(s.CAUDAL AS FLOAT)) AS caudal_promedio,
            -- Extremos reales del día (v8, 06d), no los de la media diaria
            -- de cada punto (observaciones 4.3 y 4.9). COALESCE: mientras un
            -- refresco no llene las columnas nuevas, cae a la media.
            MIN(COALESCE(s.CAUDAL_MIN, CAST(s.CAUDAL AS FLOAT))) AS caudal_minimo,
            MAX(COALESCE(s.CAUDAL_MAX, CAST(s.CAUDAL AS FLOAT))) AS caudal_maximo
        FROM dw.Series_tiempo s
        {join_puntos}
        WHERE {subquery_filter}
        AND s.CAUDAL IS NOT NULL
        """
        if fecha_inicio:
            query += " AND s.FECHA_MEDICION >= ?"
            params.append(fecha_inicio)
        if fecha_fin:
            query += " AND s.FECHA_MEDICION <= ?"
            params.append(fecha_fin)
        if pozo is not None:
            query += " AND p.es_pozo_subterraneo = ?"
            params.append(1 if pozo else 0)
        query += " GROUP BY s.FECHA_MEDICION ORDER BY s.FECHA_MEDICION DESC"

        results = await execute_query(query, params)

        caudal_por_tiempo = (
            [
                {
                    "fecha_medicion": (
                        str(r["fecha_medicion"]) if r.get("fecha_medicion") else None
                    ),
                    "caudal": r.get("caudal_promedio"),
                    "caudal_promedio": r.get("caudal_promedio"),
                    # El gráfico diario pide mínimo, promedio y máximo del día
                    # (observación 4.4 del seguimiento con la DGA). Se agregan acá
                    # porque la fila ya viene agrupada por fecha: si el frontend
                    # recibiera sólo el promedio, los tres valores del día serían
                    # el mismo número.
                    "caudal_minimo": r.get("caudal_minimo"),
                    "caudal_maximo": r.get("caudal_maximo"),
                }
                for r in results
            ]
            if results
            else []
        )
        return {
            "cuenca_identificador": cuenca_identificador,
            "total_registros": len(caudal_por_tiempo),
            "caudal_por_tiempo": caudal_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/cuencas/cuenca/series_de_tiempo/altura_linimetrica",
    tags=["Series Temporales"],
    summary="Serie temporal de altura limnimétrica por cuenca",
)
async def get_altura_linimetrica_por_tiempo_por_cuenca(
    cuenca_identificador: str = Query(
        ..., description="Código numérico o nombre de la cuenca", example="101"
    ),
    fecha_inicio: Optional[str] = Query(None),
    fecha_fin: Optional[str] = Query(None),
    pozo: Optional[bool] = Query(None, description="Filtrar por tipo de extracción"),
):
    try:
        if cuenca_identificador.isdigit():
            subquery_filter = "s.COD_CUENCA = ?"
            params = [int(cuenca_identificador)]
        else:
            subquery_filter = "s.NOM_CUENCA = ?"
            params = [cuenca_identificador]

        join_puntos = (
            "INNER JOIN dw.Puntos_Mapa p ON s.UTM_NORTE = p.UTM_Norte AND s.UTM_ESTE = p.UTM_Este"
            if pozo is not None
            else ""
        )

        query = f"""
        SELECT s.FECHA_MEDICION AS fecha_medicion, AVG(CAST(s.ALTURA_LIMNIMETRICA AS FLOAT)) AS altura_linimetrica
        FROM dw.Series_tiempo s
        {join_puntos}
        WHERE {subquery_filter}
        AND s.ALTURA_LIMNIMETRICA IS NOT NULL
        """
        if fecha_inicio:
            query += " AND s.FECHA_MEDICION >= ?"
            params.append(fecha_inicio)
        if fecha_fin:
            query += " AND s.FECHA_MEDICION <= ?"
            params.append(fecha_fin)
        if pozo is not None:
            query += " AND p.es_pozo_subterraneo = ?"
            params.append(1 if pozo else 0)
        query += " GROUP BY s.FECHA_MEDICION ORDER BY s.FECHA_MEDICION DESC"

        results = await execute_query(query, params)

        altura_por_tiempo = (
            [
                {
                    "fecha_medicion": (
                        str(r["fecha_medicion"]) if r.get("fecha_medicion") else None
                    ),
                    "altura_linimetrica": r["altura_linimetrica"],
                }
                for r in results
            ]
            if results
            else []
        )
        return {
            "cuenca_identificador": cuenca_identificador,
            "total_registros": len(altura_por_tiempo),
            "altura_por_tiempo": altura_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/cuencas/cuenca/series_de_tiempo/nivel_freatico",
    tags=["Series Temporales"],
    summary="Serie temporal de nivel freático por cuenca",
)
async def get_nivel_freatico_por_tiempo_por_cuenca(
    cuenca_identificador: str = Query(
        ..., description="Código numérico o nombre de la cuenca", example="101"
    ),
    fecha_inicio: Optional[str] = Query(None),
    fecha_fin: Optional[str] = Query(None),
    pozo: Optional[bool] = Query(None, description="Filtrar por tipo de extracción"),
):
    try:
        if cuenca_identificador.isdigit():
            subquery_filter = "s.COD_CUENCA = ?"
            params = [int(cuenca_identificador)]
        else:
            subquery_filter = "s.NOM_CUENCA = ?"
            params = [cuenca_identificador]

        join_puntos = (
            "INNER JOIN dw.Puntos_Mapa p ON s.UTM_NORTE = p.UTM_Norte AND s.UTM_ESTE = p.UTM_Este"
            if pozo is not None
            else ""
        )

        query = f"""
        SELECT s.FECHA_MEDICION AS fecha_medicion, AVG(CAST(s.NIVEL_FREATICO AS FLOAT)) AS nivel_freatico
        FROM dw.Series_tiempo s
        {join_puntos}
        WHERE {subquery_filter}
        AND s.NIVEL_FREATICO IS NOT NULL
        """
        if fecha_inicio:
            query += " AND s.FECHA_MEDICION >= ?"
            params.append(fecha_inicio)
        if fecha_fin:
            query += " AND s.FECHA_MEDICION <= ?"
            params.append(fecha_fin)
        if pozo is not None:
            query += " AND p.es_pozo_subterraneo = ?"
            params.append(1 if pozo else 0)
        query += " GROUP BY s.FECHA_MEDICION ORDER BY s.FECHA_MEDICION DESC"

        results = await execute_query(query, params)

        nivel_por_tiempo = (
            [
                {
                    "fecha_medicion": (
                        str(r["fecha_medicion"]) if r.get("fecha_medicion") else None
                    ),
                    "nivel_freatico": r["nivel_freatico"],
                }
                for r in results
            ]
            if results
            else []
        )
        return {
            "cuenca_identificador": cuenca_identificador,
            "total_registros": len(nivel_por_tiempo),
            "nivel_por_tiempo": nivel_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/cuencas/subcuenca/series_de_tiempo/caudal",
    tags=["Series Temporales"],
    summary="Serie temporal de caudal por subcuenca",
)
async def get_caudal_por_tiempo_por_subcuenca(
    cuenca_identificador: str = Query(
        ..., description="Código numérico o nombre de la subcuenca", example="101"
    ),
    fecha_inicio: Optional[str] = Query(
        None, description="Fecha de inicio en formato YYYY-MM-DD", example="2023-01-01"
    ),
    fecha_fin: Optional[str] = Query(
        None, description="Fecha de fin en formato YYYY-MM-DD", example="2023-12-31"
    ),
    pozo: Optional[bool] = Query(
        None,
        description="Filtrar por tipo de extracción: True (subterránea), False (superficial)",
    ),
):
    try:
        if cuenca_identificador.isdigit():
            subquery_filter = "s.COD_SUBCUENCA = ?"
            params = [int(cuenca_identificador)]
        else:
            subquery_filter = "s.NOM_SUBCUENCA = ?"
            params = [cuenca_identificador]

        join_puntos = (
            "INNER JOIN dw.Puntos_Mapa p ON s.UTM_NORTE = p.UTM_Norte AND s.UTM_ESTE = p.UTM_Este"
            if pozo is not None
            else ""
        )

        query = f"""
        SELECT 
            s.FECHA_MEDICION AS fecha_medicion, 
            AVG(CAST(s.CAUDAL AS FLOAT)) AS caudal_promedio,
            -- Extremos reales del día (v8, 06d), no los de la media diaria
            -- de cada punto (observaciones 4.3 y 4.9). COALESCE: mientras un
            -- refresco no llene las columnas nuevas, cae a la media.
            MIN(COALESCE(s.CAUDAL_MIN, CAST(s.CAUDAL AS FLOAT))) AS caudal_minimo,
            MAX(COALESCE(s.CAUDAL_MAX, CAST(s.CAUDAL AS FLOAT))) AS caudal_maximo
        FROM dw.Series_tiempo s
        {join_puntos}
        WHERE {subquery_filter}
        AND s.CAUDAL IS NOT NULL
        """
        if fecha_inicio:
            query += " AND s.FECHA_MEDICION >= ?"
            params.append(fecha_inicio)
        if fecha_fin:
            query += " AND s.FECHA_MEDICION <= ?"
            params.append(fecha_fin)
        if pozo is not None:
            query += " AND p.es_pozo_subterraneo = ?"
            params.append(1 if pozo else 0)
        query += " GROUP BY s.FECHA_MEDICION ORDER BY s.FECHA_MEDICION DESC"

        results = await execute_query(query, params)

        caudal_por_tiempo = (
            [
                {
                    "fecha_medicion": (
                        str(r["fecha_medicion"]) if r.get("fecha_medicion") else None
                    ),
                    "caudal": r.get("caudal_promedio"),
                    "caudal_promedio": r.get("caudal_promedio"),
                    # El gráfico diario pide mínimo, promedio y máximo del día
                    # (observación 4.4 del seguimiento con la DGA). Se agregan acá
                    # porque la fila ya viene agrupada por fecha: si el frontend
                    # recibiera sólo el promedio, los tres valores del día serían
                    # el mismo número.
                    "caudal_minimo": r.get("caudal_minimo"),
                    "caudal_maximo": r.get("caudal_maximo"),
                }
                for r in results
            ]
            if results
            else []
        )
        return {
            "subcuenca_identificador": cuenca_identificador,
            "total_registros": len(caudal_por_tiempo),
            "caudal_por_tiempo": caudal_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/cuencas/subcuenca/series_de_tiempo/altura_linimetrica",
    tags=["Series Temporales"],
    summary="Serie temporal de altura limnimétrica por subcuenca",
)
async def get_altura_linimetrica_por_tiempo_por_subcuenca(
    cuenca_identificador: str = Query(
        ..., description="Código numérico o nombre de la subcuenca", example="101"
    ),
    fecha_inicio: Optional[str] = Query(None),
    fecha_fin: Optional[str] = Query(None),
    pozo: Optional[bool] = Query(None, description="Filtrar por tipo de extracción"),
):
    try:
        if cuenca_identificador.isdigit():
            subquery_filter = "s.COD_SUBCUENCA = ?"
            params = [int(cuenca_identificador)]
        else:
            subquery_filter = "s.NOM_SUBCUENCA = ?"
            params = [cuenca_identificador]

        join_puntos = (
            "INNER JOIN dw.Puntos_Mapa p ON s.UTM_NORTE = p.UTM_Norte AND s.UTM_ESTE = p.UTM_Este"
            if pozo is not None
            else ""
        )

        query = f"""
        SELECT s.FECHA_MEDICION AS fecha_medicion, AVG(CAST(s.ALTURA_LIMNIMETRICA AS FLOAT)) AS altura_linimetrica
        FROM dw.Series_tiempo s
        {join_puntos}
        WHERE {subquery_filter}
        AND s.ALTURA_LIMNIMETRICA IS NOT NULL
        """
        if fecha_inicio:
            query += " AND s.FECHA_MEDICION >= ?"
            params.append(fecha_inicio)
        if fecha_fin:
            query += " AND s.FECHA_MEDICION <= ?"
            params.append(fecha_fin)
        if pozo is not None:
            query += " AND p.es_pozo_subterraneo = ?"
            params.append(1 if pozo else 0)
        query += " GROUP BY s.FECHA_MEDICION ORDER BY s.FECHA_MEDICION DESC"

        results = await execute_query(query, params)

        altura_por_tiempo = (
            [
                {
                    "fecha_medicion": (
                        str(r["fecha_medicion"]) if r.get("fecha_medicion") else None
                    ),
                    "altura_linimetrica": r["altura_linimetrica"],
                }
                for r in results
            ]
            if results
            else []
        )
        return {
            "subcuenca_identificador": cuenca_identificador,
            "total_registros": len(altura_por_tiempo),
            "altura_por_tiempo": altura_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/cuencas/subcuenca/series_de_tiempo/nivel_freatico",
    tags=["Series Temporales"],
    summary="Serie temporal de nivel freático por subcuenca",
)
async def get_nivel_freatico_por_tiempo_por_subcuenca(
    cuenca_identificador: str = Query(
        ..., description="Código numérico o nombre de la subcuenca", example="101"
    ),
    fecha_inicio: Optional[str] = Query(None),
    fecha_fin: Optional[str] = Query(None),
    pozo: Optional[bool] = Query(None, description="Filtrar por tipo de extracción"),
):
    try:
        if cuenca_identificador.isdigit():
            subquery_filter = "s.COD_SUBCUENCA = ?"
            params = [int(cuenca_identificador)]
        else:
            subquery_filter = "s.NOM_SUBCUENCA = ?"
            params = [cuenca_identificador]

        join_puntos = (
            "INNER JOIN dw.Puntos_Mapa p ON s.UTM_NORTE = p.UTM_Norte AND s.UTM_ESTE = p.UTM_Este"
            if pozo is not None
            else ""
        )

        query = f"""
        SELECT s.FECHA_MEDICION AS fecha_medicion, AVG(CAST(s.NIVEL_FREATICO AS FLOAT)) AS nivel_freatico
        FROM dw.Series_tiempo s
        {join_puntos}
        WHERE {subquery_filter}
        AND s.NIVEL_FREATICO IS NOT NULL
        """
        if fecha_inicio:
            query += " AND s.FECHA_MEDICION >= ?"
            params.append(fecha_inicio)
        if fecha_fin:
            query += " AND s.FECHA_MEDICION <= ?"
            params.append(fecha_fin)
        if pozo is not None:
            query += " AND p.es_pozo_subterraneo = ?"
            params.append(1 if pozo else 0)
        query += " GROUP BY s.FECHA_MEDICION ORDER BY s.FECHA_MEDICION DESC"

        results = await execute_query(query, params)

        nivel_por_tiempo = (
            [
                {
                    "fecha_medicion": (
                        str(r["fecha_medicion"]) if r.get("fecha_medicion") else None
                    ),
                    "nivel_freatico": r["nivel_freatico"],
                }
                for r in results
            ]
            if results
            else []
        )
        return {
            "subcuenca_identificador": cuenca_identificador,
            "total_registros": len(nivel_por_tiempo),
            "nivel_por_tiempo": nivel_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/cuencas/subsubcuenca/series_de_tiempo/caudal",
    tags=["Series Temporales"],
    summary="Serie temporal de caudal por subsubcuenca",
)
async def get_caudal_por_tiempo_por_subsubcuenca(
    cuenca_identificador: str = Query(
        ..., description="Código numérico o nombre de la subsubcuenca", example="101"
    ),
    fecha_inicio: Optional[str] = Query(
        None, description="Fecha de inicio en formato YYYY-MM-DD", example="2023-01-01"
    ),
    fecha_fin: Optional[str] = Query(
        None, description="Fecha de fin en formato YYYY-MM-DD", example="2023-12-31"
    ),
    pozo: Optional[bool] = Query(
        None,
        description="Filtrar por tipo de extracción: True (subterránea), False (superficial)",
    ),
):
    try:
        if cuenca_identificador.isdigit():
            subquery_filter = "s.COD_SUBSUBCUENCA = ?"
            params = [int(cuenca_identificador)]
        else:
            subquery_filter = "s.NOM_SUBSUBCUENCA = ?"
            params = [cuenca_identificador]

        join_puntos = (
            "INNER JOIN dw.Puntos_Mapa p ON s.UTM_NORTE = p.UTM_Norte AND s.UTM_ESTE = p.UTM_Este"
            if pozo is not None
            else ""
        )

        query = f"""
        SELECT 
            s.FECHA_MEDICION AS fecha_medicion, 
            AVG(CAST(s.CAUDAL AS FLOAT)) AS caudal_promedio,
            -- Extremos reales del día (v8, 06d), no los de la media diaria
            -- de cada punto (observaciones 4.3 y 4.9). COALESCE: mientras un
            -- refresco no llene las columnas nuevas, cae a la media.
            MIN(COALESCE(s.CAUDAL_MIN, CAST(s.CAUDAL AS FLOAT))) AS caudal_minimo,
            MAX(COALESCE(s.CAUDAL_MAX, CAST(s.CAUDAL AS FLOAT))) AS caudal_maximo
        FROM dw.Series_tiempo s
        {join_puntos}
        WHERE {subquery_filter}
        AND s.CAUDAL IS NOT NULL
        """
        if fecha_inicio:
            query += " AND s.FECHA_MEDICION >= ?"
            params.append(fecha_inicio)
        if fecha_fin:
            query += " AND s.FECHA_MEDICION <= ?"
            params.append(fecha_fin)
        if pozo is not None:
            query += " AND p.es_pozo_subterraneo = ?"
            params.append(1 if pozo else 0)
        query += " GROUP BY s.FECHA_MEDICION ORDER BY s.FECHA_MEDICION DESC"

        results = await execute_query(query, params)

        caudal_por_tiempo = (
            [
                {
                    "fecha_medicion": (
                        str(r["fecha_medicion"]) if r.get("fecha_medicion") else None
                    ),
                    "caudal": r.get("caudal_promedio"),
                    "caudal_promedio": r.get("caudal_promedio"),
                    # El gráfico diario pide mínimo, promedio y máximo del día
                    # (observación 4.4 del seguimiento con la DGA). Se agregan acá
                    # porque la fila ya viene agrupada por fecha: si el frontend
                    # recibiera sólo el promedio, los tres valores del día serían
                    # el mismo número.
                    "caudal_minimo": r.get("caudal_minimo"),
                    "caudal_maximo": r.get("caudal_maximo"),
                }
                for r in results
            ]
            if results
            else []
        )
        return {
            "subsubcuenca_identificador": cuenca_identificador,
            "total_registros": len(caudal_por_tiempo),
            "caudal_por_tiempo": caudal_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/cuencas/subsubcuenca/series_de_tiempo/altura_linimetrica",
    tags=["Series Temporales"],
    summary="Serie temporal de altura limnimétrica por subsubcuenca",
)
async def get_altura_linimetrica_por_tiempo_por_subsubcuenca(
    cuenca_identificador: str = Query(
        ..., description="Código numérico o nombre de la subsubcuenca", example="101"
    ),
    fecha_inicio: Optional[str] = Query(None),
    fecha_fin: Optional[str] = Query(None),
    pozo: Optional[bool] = Query(None, description="Filtrar por tipo de extracción"),
):
    try:
        if cuenca_identificador.isdigit():
            subquery_filter = "s.COD_SUBSUBCUENCA = ?"
            params = [int(cuenca_identificador)]
        else:
            subquery_filter = "s.NOM_SUBSUBCUENCA = ?"
            params = [cuenca_identificador]

        join_puntos = (
            "INNER JOIN dw.Puntos_Mapa p ON s.UTM_NORTE = p.UTM_Norte AND s.UTM_ESTE = p.UTM_Este"
            if pozo is not None
            else ""
        )

        query = f"""
        SELECT s.FECHA_MEDICION AS fecha_medicion, AVG(CAST(s.ALTURA_LIMNIMETRICA AS FLOAT)) AS altura_linimetrica
        FROM dw.Series_tiempo s
        {join_puntos}
        WHERE {subquery_filter}
        AND s.ALTURA_LIMNIMETRICA IS NOT NULL
        """
        if fecha_inicio:
            query += " AND s.FECHA_MEDICION >= ?"
            params.append(fecha_inicio)
        if fecha_fin:
            query += " AND s.FECHA_MEDICION <= ?"
            params.append(fecha_fin)
        if pozo is not None:
            query += " AND p.es_pozo_subterraneo = ?"
            params.append(1 if pozo else 0)
        query += " GROUP BY s.FECHA_MEDICION ORDER BY s.FECHA_MEDICION DESC"

        results = await execute_query(query, params)

        altura_por_tiempo = (
            [
                {
                    "fecha_medicion": (
                        str(r["fecha_medicion"]) if r.get("fecha_medicion") else None
                    ),
                    "altura_linimetrica": r["altura_linimetrica"],
                }
                for r in results
            ]
            if results
            else []
        )
        return {
            "subsubcuenca_identificador": cuenca_identificador,
            "total_registros": len(altura_por_tiempo),
            "altura_por_tiempo": altura_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/cuencas/subsubcuenca/series_de_tiempo/nivel_freatico",
    tags=["Series Temporales"],
    summary="Serie temporal de nivel freático por subsubcuenca",
)
async def get_nivel_freatico_por_tiempo_por_subsubcuenca(
    cuenca_identificador: str = Query(
        ..., description="Código numérico o nombre de la subsubcuenca", example="101"
    ),
    fecha_inicio: Optional[str] = Query(None),
    fecha_fin: Optional[str] = Query(None),
    pozo: Optional[bool] = Query(None, description="Filtrar por tipo de extracción"),
):
    try:
        if cuenca_identificador.isdigit():
            subquery_filter = "s.COD_SUBSUBCUENCA = ?"
            params = [int(cuenca_identificador)]
        else:
            subquery_filter = "s.NOM_SUBSUBCUENCA = ?"
            params = [cuenca_identificador]

        join_puntos = (
            "INNER JOIN dw.Puntos_Mapa p ON s.UTM_NORTE = p.UTM_Norte AND s.UTM_ESTE = p.UTM_Este"
            if pozo is not None
            else ""
        )

        query = f"""
        SELECT s.FECHA_MEDICION AS fecha_medicion, AVG(CAST(s.NIVEL_FREATICO AS FLOAT)) AS nivel_freatico
        FROM dw.Series_tiempo s
        {join_puntos}
        WHERE {subquery_filter}
        AND s.NIVEL_FREATICO IS NOT NULL
        """
        if fecha_inicio:
            query += " AND s.FECHA_MEDICION >= ?"
            params.append(fecha_inicio)
        if fecha_fin:
            query += " AND s.FECHA_MEDICION <= ?"
            params.append(fecha_fin)
        if pozo is not None:
            query += " AND p.es_pozo_subterraneo = ?"
            params.append(1 if pozo else 0)
        query += " GROUP BY s.FECHA_MEDICION ORDER BY s.FECHA_MEDICION DESC"

        results = await execute_query(query, params)

        nivel_por_tiempo = (
            [
                {
                    "fecha_medicion": (
                        str(r["fecha_medicion"]) if r.get("fecha_medicion") else None
                    ),
                    "nivel_freatico": r["nivel_freatico"],
                }
                for r in results
            ]
            if results
            else []
        )
        return {
            "subsubcuenca_identificador": cuenca_identificador,
            "total_registros": len(nivel_por_tiempo),
            "nivel_por_tiempo": nivel_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/cuencas/shac/series_de_tiempo/caudal",
    tags=["Series Temporales"],
    summary="Serie temporal de caudal por SHAC",
    description="Obtiene la serie temporal de caudal usando dw.Series_tiempo agrupada por Sector Hidrogeológico de Aprovechamiento Común (SHAC).",
)
async def get_caudal_por_tiempo_por_shac(
    shac_identificador: str = Query(
        ..., description="Código o nombre del SHAC", example="121"
    ),
    fecha_inicio: Optional[str] = Query(
        None, description="Fecha de inicio en formato YYYY-MM-DD"
    ),
    fecha_fin: Optional[str] = Query(
        None, description="Fecha de fin en formato YYYY-MM-DD"
    ),
    pozo: Optional[bool] = Query(None, description="Filtrar por tipo de extracción"),
):
    try:
        if shac_identificador.isdigit():
            shac_filter = "p.COD_SECTOR_SHA = ?"
            params = [int(shac_identificador)]
        else:
            shac_filter = "p.SECTOR_SHA = ?"
            params = [shac_identificador]

        query = f"""
        SELECT 
            s.FECHA_MEDICION AS fecha_medicion, 
            AVG(CAST(s.CAUDAL AS FLOAT)) AS caudal_promedio,
            -- Extremos reales del día (v8, 06d), no los de la media diaria
            -- de cada punto (observaciones 4.3 y 4.9). COALESCE: mientras un
            -- refresco no llene las columnas nuevas, cae a la media.
            MIN(COALESCE(s.CAUDAL_MIN, CAST(s.CAUDAL AS FLOAT))) AS caudal_minimo,
            MAX(COALESCE(s.CAUDAL_MAX, CAST(s.CAUDAL AS FLOAT))) AS caudal_maximo
        FROM dw.Series_tiempo s
        INNER JOIN dw.Puntos_Mapa p 
            ON s.UTM_NORTE = p.UTM_Norte 
            AND s.UTM_ESTE = p.UTM_Este
        WHERE {shac_filter}
          AND s.CAUDAL IS NOT NULL
        """

        if fecha_inicio:
            query += " AND s.FECHA_MEDICION >= ?"
            params.append(fecha_inicio)

        if fecha_fin:
            query += " AND s.FECHA_MEDICION <= ?"
            params.append(fecha_fin)

        if pozo is not None:
            query += " AND p.es_pozo_subterraneo = ?"
            params.append(1 if pozo else 0)

        query += " GROUP BY s.FECHA_MEDICION ORDER BY s.FECHA_MEDICION DESC"

        results = await execute_query(query, params)

        if not results:
            raise HTTPException(
                status_code=404,
                detail="No se encontraron datos de caudal para el período o SHAC especificado.",
            )

        caudal_por_tiempo = [
            {
                "fecha_medicion": (
                    str(r["fecha_medicion"]) if r.get("fecha_medicion") else None
                ),
                "caudal": r.get("caudal_promedio"),
                "caudal_promedio": r.get("caudal_promedio"),
                # El gráfico diario pide mínimo, promedio y máximo del día
                # (observación 4.4 del seguimiento con la DGA). Se agregan acá
                # porque la fila ya viene agrupada por fecha: si el frontend
                # recibiera sólo el promedio, los tres valores del día serían
                # el mismo número.
                "caudal_minimo": r.get("caudal_minimo"),
                "caudal_maximo": r.get("caudal_maximo"),
            }
            for r in results
        ]

        return {
            "shac_identificador": shac_identificador,
            "total_registros": len(caudal_por_tiempo),
            "caudal_por_tiempo": caudal_por_tiempo,
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error in get_caudal_por_tiempo_por_shac: {e}")
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/cuencas/shac/series_de_tiempo/altura_linimetrica",
    tags=["Series Temporales"],
    summary="Serie temporal de altura limnimétrica por SHAC",
)
async def get_altura_linimetrica_por_tiempo_por_shac(
    shac_identificador: str = Query(
        ..., description="Código o nombre del SHAC", example="121"
    ),
    fecha_inicio: Optional[str] = Query(
        None, description="Fecha de inicio en formato YYYY-MM-DD"
    ),
    fecha_fin: Optional[str] = Query(
        None, description="Fecha de fin en formato YYYY-MM-DD"
    ),
    pozo: Optional[bool] = Query(None, description="Filtrar por tipo de extracción"),
):
    try:
        if shac_identificador.isdigit():
            shac_filter = "p.COD_SECTOR_SHA = ?"
            params = [int(shac_identificador)]
        else:
            shac_filter = "p.SECTOR_SHA = ?"
            params = [shac_identificador]

        query = f"""
        SELECT
            s.FECHA_MEDICION AS fecha_medicion,
            AVG(CAST(s.ALTURA_LIMNIMETRICA AS FLOAT)) AS altura_linimetrica
        FROM dw.Series_tiempo s
        INNER JOIN dw.Puntos_Mapa p
            ON s.UTM_NORTE = p.UTM_Norte
            AND s.UTM_ESTE = p.UTM_Este
        WHERE {shac_filter}
          AND s.ALTURA_LIMNIMETRICA IS NOT NULL
        """

        if fecha_inicio:
            query += " AND s.FECHA_MEDICION >= ?"
            params.append(fecha_inicio)
        if fecha_fin:
            query += " AND s.FECHA_MEDICION <= ?"
            params.append(fecha_fin)
        if pozo is not None:
            query += " AND p.es_pozo_subterraneo = ?"
            params.append(1 if pozo else 0)
        query += " GROUP BY s.FECHA_MEDICION ORDER BY s.FECHA_MEDICION DESC"

        results = await execute_query(query, params)

        if not results:
            raise HTTPException(
                status_code=404,
                detail="No se encontraron datos de altura limnimétrica para el período o SHAC especificado.",
            )

        altura_por_tiempo = [
            {
                "fecha_medicion": (
                    str(r["fecha_medicion"]) if r.get("fecha_medicion") else None
                ),
                "altura_linimetrica": r.get("altura_linimetrica"),
            }
            for r in results
        ]

        return {
            "shac_identificador": shac_identificador,
            "total_registros": len(altura_por_tiempo),
            "altura_por_tiempo": altura_por_tiempo,
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error in get_altura_linimetrica_por_tiempo_por_shac: {e}")
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get(
    "/cuencas/shac/series_de_tiempo/nivel_freatico",
    tags=["Series Temporales"],
    summary="Serie temporal de nivel freático por SHAC",
)
async def get_nivel_freatico_por_tiempo_por_shac(
    shac_identificador: str = Query(
        ..., description="Código o nombre del SHAC", example="121"
    ),
    fecha_inicio: Optional[str] = Query(
        None, description="Fecha de inicio en formato YYYY-MM-DD"
    ),
    fecha_fin: Optional[str] = Query(
        None, description="Fecha de fin en formato YYYY-MM-DD"
    ),
    pozo: Optional[bool] = Query(None, description="Filtrar por tipo de extracción"),
):
    try:
        if shac_identificador.isdigit():
            shac_filter = "p.COD_SECTOR_SHA = ?"
            params = [int(shac_identificador)]
        else:
            shac_filter = "p.SECTOR_SHA = ?"
            params = [shac_identificador]

        query = f"""
        SELECT
            s.FECHA_MEDICION AS fecha_medicion,
            AVG(CAST(s.NIVEL_FREATICO AS FLOAT)) AS nivel_freatico
        FROM dw.Series_tiempo s
        INNER JOIN dw.Puntos_Mapa p
            ON s.UTM_NORTE = p.UTM_Norte
            AND s.UTM_ESTE = p.UTM_Este
        WHERE {shac_filter}
          AND s.NIVEL_FREATICO IS NOT NULL
        """

        if fecha_inicio:
            query += " AND s.FECHA_MEDICION >= ?"
            params.append(fecha_inicio)
        if fecha_fin:
            query += " AND s.FECHA_MEDICION <= ?"
            params.append(fecha_fin)
        if pozo is not None:
            query += " AND p.es_pozo_subterraneo = ?"
            params.append(1 if pozo else 0)
        query += " GROUP BY s.FECHA_MEDICION ORDER BY s.FECHA_MEDICION DESC"

        results = await execute_query(query, params)

        if not results:
            raise HTTPException(
                status_code=404,
                detail="No se encontraron datos de nivel freático para el período o SHAC especificado.",
            )

        nivel_por_tiempo = [
            {
                "fecha_medicion": (
                    str(r["fecha_medicion"]) if r.get("fecha_medicion") else None
                ),
                "nivel_freatico": r.get("nivel_freatico"),
            }
            for r in results
        ]

        return {
            "shac_identificador": shac_identificador,
            "total_registros": len(nivel_por_tiempo),
            "nivel_por_tiempo": nivel_por_tiempo,
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error in get_nivel_freatico_por_tiempo_por_shac: {e}")
        raise HTTPException(status_code=500, detail={"error": str(e)})


# ---------------------------------------------------------------------------
# Series de UNA obra (observación 2.3, revisión de noviembre).
#
# Antes leían dw.Series_Tiempo, que es api.Punto_Dia: un día por coordenada con
# todas las obras del punto mezcladas. En una coordenada compartida el gráfico
# promediaba dos obras, y la extracción anual restaba lecturas de dos
# totalizadores distintos. Ahora leen api.Obra_Dia (PK id_obra, fecha) de la
# obra que pide `codigo_obra` o, sin él, de la obra principal del punto, la
# misma que muestran /puntos/info y /puntos/estadisticas.
# ---------------------------------------------------------------------------

_CODIGO_OBRA_QUERY = Query(
    None,
    max_length=LARGO_MAXIMO_CODIGO,
    description=(
        "Obra de la coordenada. Sin él, la obra principal del punto (la de más "
        "mediciones), la misma de /puntos/info."
    ),
)


async def _id_obra_del_punto(
    utm_norte: int, utm_este: int, codigo_obra: Optional[str]
) -> int:
    obra = await obra_del_punto(execute_query, utm_norte, utm_este, codigo_obra)
    return obra["id_obra"]


def _filtro_fechas(
    where: str, params: list, fecha_inicio: Optional[str], fecha_fin: Optional[str]
) -> str:
    if fecha_inicio:
        where += " AND fecha >= ?"
        params.append(fecha_inicio)
    if fecha_fin:
        where += " AND fecha <= ?"
        params.append(fecha_fin)
    return where


async def _serie_diaria_obra(
    utm_norte: int,
    utm_este: int,
    codigo_obra: Optional[str],
    prefijo: str,
    fecha_inicio: Optional[str],
    fecha_fin: Optional[str],
) -> list:
    """Media diaria de una métrica (caudal, altura o nivel) de la obra."""
    id_obra = await _id_obra_del_punto(utm_norte, utm_este, codigo_obra)
    params: list = [id_obra]
    where = _filtro_fechas(
        f"WHERE id_obra = ? AND {prefijo}_n > 0", params, fecha_inicio, fecha_fin
    )
    filas = await execute_query(
        f"SELECT fecha AS fecha_medicion, {prefijo}_suma / {prefijo}_n AS valor "
        f"FROM api.Obra_Dia {where} ORDER BY fecha DESC",
        params,
    )
    return [
        {
            "fecha_medicion": (
                str(r.get("fecha_medicion")) if r.get("fecha_medicion") else None
            ),
            "valor": r.get("valor"),
        }
        for r in (filas or [])
    ]


@router.get("/puntos/series_de_tiempo/caudal", tags=["Series Temporales"])
async def get_caudal_por_tiempo_por_punto(
    utm_norte: int = Query(...),
    utm_este: int = Query(...),
    fecha_inicio: Optional[str] = Query(None),
    fecha_fin: Optional[str] = Query(None),
    codigo_obra: Optional[str] = _CODIGO_OBRA_QUERY,
):
    try:
        serie = await _serie_diaria_obra(
            utm_norte, utm_este, codigo_obra, "caudal", fecha_inicio, fecha_fin
        )
        caudal_por_tiempo = [
            {
                "fecha_medicion": d["fecha_medicion"],
                "caudal": d["valor"],
                "caudal_promedio": d["valor"],
            }
            for d in serie
        ]
        return {
            "utm_norte": utm_norte,
            "utm_este": utm_este,
            "total_registros": len(caudal_por_tiempo),
            "caudal_por_tiempo": caudal_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get("/puntos/series_de_tiempo/altura_linimetrica", tags=["Series Temporales"])
async def get_altura_linimetrica_por_tiempo_por_punto(
    utm_norte: int = Query(...),
    utm_este: int = Query(...),
    fecha_inicio: Optional[str] = Query(None),
    fecha_fin: Optional[str] = Query(None),
    codigo_obra: Optional[str] = _CODIGO_OBRA_QUERY,
):
    try:
        serie = await _serie_diaria_obra(
            utm_norte, utm_este, codigo_obra, "altura", fecha_inicio, fecha_fin
        )
        altura_por_tiempo = [
            {"fecha_medicion": d["fecha_medicion"], "altura_linimetrica": d["valor"]}
            for d in serie
        ]
        return {
            "utm_norte": utm_norte,
            "utm_este": utm_este,
            "total_registros": len(altura_por_tiempo),
            "registros_retornados": len(altura_por_tiempo),
            "altura_por_tiempo": altura_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get("/puntos/series_de_tiempo/nivel_freatico", tags=["Series Temporales"])
async def get_nivel_freatico_por_tiempo_por_punto(
    utm_norte: int = Query(...),
    utm_este: int = Query(...),
    fecha_inicio: Optional[str] = Query(None),
    fecha_fin: Optional[str] = Query(None),
    codigo_obra: Optional[str] = _CODIGO_OBRA_QUERY,
):
    try:
        serie = await _serie_diaria_obra(
            utm_norte, utm_este, codigo_obra, "nivel", fecha_inicio, fecha_fin
        )
        nivel_por_tiempo = [
            {"fecha_medicion": d["fecha_medicion"], "nivel_freatico": d["valor"]}
            for d in serie
        ]
        return {
            "utm_norte": utm_norte,
            "utm_este": utm_este,
            "total_registros": len(nivel_por_tiempo),
            "registros_retornados": len(nivel_por_tiempo),
            "nivel_por_tiempo": nivel_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get("/puntos/series_de_tiempo/totalizador", tags=["Series Temporales"])
async def get_totalizador_por_tiempo_por_punto(
    utm_norte: int = Query(...),
    utm_este: int = Query(...),
    fecha_inicio: Optional[str] = Query(None),
    fecha_fin: Optional[str] = Query(None),
    codigo_obra: Optional[str] = _CODIGO_OBRA_QUERY,
):
    """Lectura acumulada del flujómetro (m³) de una obra, un valor por día.

    Mismo criterio que /puntos/extraccion_anual: las lecturas negativas son
    desbordes del contador (etl.Regla TOTALIZADOR_NEGATIVO) y no se devuelven.
    api.Obra_Dia guarda MAX(TOTALIZADOR) del día, que en un contador
    acumulado es la última lectura.
    """
    try:
        id_obra = await _id_obra_del_punto(utm_norte, utm_este, codigo_obra)
        params: list = [id_obra]
        where = _filtro_fechas(
            "WHERE id_obra = ? AND totalizador_max IS NOT NULL "
            "AND CAST(totalizador_max AS float) >= 0",
            params,
            fecha_inicio,
            fecha_fin,
        )
        results = await execute_query(
            "SELECT fecha AS fecha_medicion, "
            "CAST(totalizador_max AS float) AS totalizador "
            f"FROM api.Obra_Dia {where} ORDER BY fecha DESC",
            params,
        )

        totalizador_por_tiempo = [
            {
                "fecha_medicion": (
                    str(r.get("fecha_medicion")) if r.get("fecha_medicion") else None
                ),
                "totalizador": r.get("totalizador"),
            }
            for r in (results or [])
        ]
        return {
            "utm_norte": utm_norte,
            "utm_este": utm_este,
            "total_registros": len(totalizador_por_tiempo),
            "totalizador_por_tiempo": totalizador_por_tiempo,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})


@router.get("/puntos/extraccion_anual", tags=["Series Temporales"])
async def get_extraccion_anual_por_punto(
    utm_norte: int = Query(...),
    utm_este: int = Query(...),
    codigo_obra: Optional[str] = _CODIGO_OBRA_QUERY,
):
    """Extracción anual de una obra, calculada desde el totalizador.

    El totalizador es un contador acumulado de metros cúbicos, así que lo
    extraído en un año es la diferencia entre la última y la primera lectura
    de ese año. La resta solo vale si el contador avanzó: si la última lectura
    es menor o igual que la primera, hubo un cambio de flujómetro o un reinicio
    a cero, y el año queda sin valor en vez de con una diferencia negativa o
    un cero que se leería como "no extrajo agua".

    Se calcula sobre UNA obra (api.Obra_Dia): con dos obras en la misma
    coordenada, la resta mezclaba dos contadores (observación 2.3).
    """
    try:
        id_obra = await _id_obra_del_punto(utm_norte, utm_este, codigo_obra)
        # FIRST_VALUE/LAST_VALUE y no MIN/MAX: sobre un contador que se
        # reinicia, el valor mínimo del año no es el primero del año, y esa
        # diferencia es justamente lo que hay que detectar.
        query = """
        WITH lecturas AS (
            SELECT
                YEAR(fecha) AS anio,
                fecha AS FECHA_MEDICION,
                CAST(totalizador_max AS float) AS totalizador
            FROM api.Obra_Dia
            WHERE id_obra = ? AND totalizador_max IS NOT NULL
              -- Un contador acumulado no puede ser negativo: una sola lectura
              -- negativa desvirtúa la resta del año.
              AND CAST(totalizador_max AS float) >= 0
        ),
        extremos AS (
            SELECT
                anio,
                FIRST_VALUE(totalizador) OVER (
                    PARTITION BY anio ORDER BY FECHA_MEDICION
                    ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING
                ) AS totalizador_inicial,
                LAST_VALUE(totalizador) OVER (
                    PARTITION BY anio ORDER BY FECHA_MEDICION
                    ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING
                ) AS totalizador_final,
                MIN(FECHA_MEDICION) OVER (PARTITION BY anio) AS fecha_inicial,
                MAX(FECHA_MEDICION) OVER (PARTITION BY anio) AS fecha_final,
                COUNT(*) OVER (PARTITION BY anio) AS dias_con_lectura
            FROM lecturas
        )
        SELECT DISTINCT
            anio, totalizador_inicial, totalizador_final,
            fecha_inicial, fecha_final, dias_con_lectura
        FROM extremos
        ORDER BY anio
        """
        results = await execute_query(query, [id_obra]) or []

        extraccion_anual = []
        for r in results:
            inicial = r.get("totalizador_inicial")
            final = r.get("totalizador_final")
            dias = r.get("dias_con_lectura") or 0

            if inicial is None or final is None:
                extraidos_m3, motivo = None, "sin_lectura"
            elif dias < 2:
                # Una sola lectura en el año no permite ninguna diferencia.
                extraidos_m3, motivo = None, "lectura_unica"
            elif final > inicial:
                extraidos_m3, motivo = final - inicial, None
            elif final < inicial:
                extraidos_m3, motivo = None, "reinicio_o_cambio_flujometro"
            else:
                extraidos_m3, motivo = None, "sin_avance"

            extraccion_anual.append(
                {
                    "anio": r.get("anio"),
                    "totalizador_inicial": inicial,
                    "totalizador_final": final,
                    "fecha_inicial": (
                        str(r.get("fecha_inicial")) if r.get("fecha_inicial") else None
                    ),
                    "fecha_final": (
                        str(r.get("fecha_final")) if r.get("fecha_final") else None
                    ),
                    "dias_con_lectura": dias,
                    # El gráfico compara contra el volumen autorizado, que la
                    # API publica en litros: se entregan las dos unidades para
                    # que el frontend no tenga que saber el factor.
                    "extraccion_m3": extraidos_m3,
                    "extraccion_litros": (
                        extraidos_m3 * 1000 if extraidos_m3 is not None else None
                    ),
                    "motivo_sin_dato": motivo,
                }
            )

        return {
            "utm_norte": utm_norte,
            "utm_este": utm_este,
            "total_registros": len(extraccion_anual),
            "extraccion_anual": extraccion_anual,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail={"error": str(e)})
