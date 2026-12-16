"""Qué obra muestra el panel de un punto del mapa (observación 2.3, revisión de noviembre).

El mapa dibuja un marcador por coordenada, pero varias obras pueden compartir una
coordenada (358 obras en 166 coordenadas al 2026-11-23). Los endpoints del panel
sumaban todas las obras del punto, así que las cifras no coincidían con las de la
obra que el panel nombra: OB-0503-2474 mostraba 27.501 registros, que son los suyos
más los de OB-0503-2637, que está en el mismo punto.

Ahora el panel muestra siempre UNA obra:
- la que pide `codigo_obra`, que tiene que estar en esa coordenada, o
- si no se pide, la obra principal del punto: la que tiene más mediciones (a igual
  número, la de menor id_obra).

`/puntos/info` devuelve esa obra en `codigo` y todas las de la coordenada en
`codigos_obra`, en el mismo orden, para que el panel ofrezca elegir otra.
"""

from typing import Awaitable, Callable, List, Optional

from fastapi import HTTPException

# Mismo orden en todos los endpoints: la primera fila es la obra principal.
ORDEN_OBRAS_DEL_PUNTO = "ORDER BY CASE WHEN n_mediciones IS NULL THEN 1 ELSE 0 END, n_mediciones DESC, id_obra"

LARGO_MAXIMO_CODIGO = 50


def normalizar_codigo(codigo_obra: Optional[str]) -> Optional[str]:
    """Código sin espacios alrededor; vacío cuenta como no pedido."""
    if codigo_obra is None:
        return None
    codigo = codigo_obra.strip()
    return codigo or None


async def obra_del_punto(
    execute_query: Callable[..., Awaitable[List[dict]]],
    utm_norte: int,
    utm_este: int,
    codigo_obra: Optional[str] = None,
    columnas: str = "id_obra, codigo",
) -> dict:
    """Fila de api.Obra de la obra que muestra el panel, o 404.

    `execute_query` se recibe del router que llama, para que cada router siga
    siendo el único punto que los tests reemplazan.
    """
    codigo = normalizar_codigo(codigo_obra)
    sql = f"SELECT TOP 1 {columnas} FROM api.Obra WHERE utm_norte = ? AND utm_este = ?"
    params: list = [utm_norte, utm_este]
    if codigo:
        sql += " AND codigo = ?"
        params.append(codigo)
    filas = await execute_query(f"{sql} {ORDEN_OBRAS_DEL_PUNTO}", params)
    if filas:
        return filas[0]
    if codigo:
        raise HTTPException(
            status_code=404,
            detail=f"La obra {codigo} no está en la coordenada {utm_norte} / {utm_este}",
        )
    raise HTTPException(status_code=404, detail="Punto no encontrado")
