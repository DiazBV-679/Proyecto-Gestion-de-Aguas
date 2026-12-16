"""
Top de usuarios (titulares de derechos) por cuenca, subcuenca o sector SHAC.

Reemplaza el archivo estático `top_usuarios.json`, que existía porque
`NOMBRE_COMPLETO_USUARIO` solo vivía en `dw.Mediciones_full` y agregarlo para una
cuenca escaneaba 71,8 M de filas (~4 min). Con `dw.Usuario_Obra` —una fila por
(titular, obra), 6.578 filas— la misma pregunta se contesta en línea: se va el
script offline, su dependencia de `node` y el archivo que había que embarcar.

Lo que NO se va es la necesidad de reconstruir después de cada carga del DW.
`pipeline.sql` rehace seis tablas derivadas de `Mediciones_full` pero no estas
dos, así que si nadie corre `sql/dw_usuario.sql` el top queda viejo igual que
quedaba el JSON. El modo de falla se movió de un archivo a una tabla; lo que
cambió es que ahora es consultable y el script trae sus propias verificaciones.

Las tablas las crea `sql/dw_usuario.sql`. Leer ese encabezado antes de tocar
esto: explica por qué el titular se llavea por nombre (el ETL descarta los
identificadores del origen, así que los homónimos se funden) y por qué la
relación es muchos a muchos y no "el titular actual".

Solo se filtra por los tres niveles que tienen índice —cuenca, subcuenca y
SHAC—, que son además los que consume el visualizador. `Cod_Subsubcuenca` existe
en la tabla pero no tiene índice: agregarlo como filtro sin crear el índice
invita a un scan.
"""

import logging
from typing import Optional

from fastapi import APIRouter, HTTPException, Query

from core.database import execute_query

router = APIRouter()

LIMITE_POR_DEFECTO = 10
LIMITE_MAXIMO = 100


@router.get(
    "/usuarios/top",
    tags=["Usuarios"],
    summary="Top de usuarios por cuenca, subcuenca o SHAC",
    description=(
        "Titulares de derechos con más obras en el nivel indicado, ordenados por "
        "número de obras; el número de reportes desempata. Indique exactamente "
        "uno de cod_cuenca, cod_subcuenca o shac."
    ),
)
async def get_top_usuarios(
    cod_cuenca: Optional[int] = Query(None, description="Código de cuenca", example=101),
    cod_subcuenca: Optional[int] = Query(None, description="Código de subcuenca"),
    shac: Optional[int] = Query(
        None, description="Código de sector SHAC (COD_SECTOR_SHA)"
    ),
    limit: int = Query(
        LIMITE_POR_DEFECTO, description="Cantidad máxima de usuarios a devolver"
    ),
):
    # Un solo nivel por consulta: combinarlos daría un recuento ambiguo —las
    # obras de una subcuenca son un subconjunto de las de su cuenca— y ninguna
    # pantalla lo necesita.
    niveles = {
        "Cod_Cuenca": cod_cuenca,
        "Cod_Subcuenca": cod_subcuenca,
        "Cod_Sector_Sha": shac,
    }
    indicados = {col: val for col, val in niveles.items() if val is not None}

    if len(indicados) != 1:
        raise HTTPException(
            status_code=400,
            detail="Indique exactamente uno de cod_cuenca, cod_subcuenca o shac",
        )

    columna, valor = next(iter(indicados.items()))
    # La columna sale del diccionario de arriba, nunca del request: lo que llega
    # del cliente viaja siempre como parámetro.
    tope = max(1, min(int(limit), LIMITE_MAXIMO))

    query = f"""
    SELECT TOP {tope}
        u.Nombre AS nombre,
        COUNT(*) AS obras,
        SUM(uo.N_Reportes) AS reportes
    FROM dw.Usuario_Obra uo
    INNER JOIN dw.Usuario u ON u.Id_Usuario = uo.Id_Usuario
    WHERE uo.{columna} = ?
    GROUP BY u.Nombre
    -- Mismo criterio que /informantes y que el script que esto reemplaza: manda
    -- el número de obras y los reportes desempatan (cat. 3.8). El nombre cierra
    -- el desempate: en el SHAC 114 tres titulares tienen 10 obras cada uno, y
    -- sin este tercer criterio el orden entre ellos cambiaba de una llamada a
    -- otra según lo que devolviera el motor.
    ORDER BY obras DESC, reportes DESC, nombre ASC
    """

    try:
        results = await execute_query(query, [valor]) or []
    except Exception as e:
        logging.error(f"Error al consultar el top de usuarios ({columna}={valor}): {e}")
        raise HTTPException(
            status_code=500, detail="No se pudo consultar el top de usuarios."
        )

    return {
        "nivel": columna,
        "codigo": valor,
        "usuarios": [
            {
                "nombre": r.get("nombre"),
                "obras": r.get("obras") or 0,
                "reportes": r.get("reportes") or 0,
            }
            for r in results
        ],
    }
