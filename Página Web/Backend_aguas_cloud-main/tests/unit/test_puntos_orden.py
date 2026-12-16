# Observaciones 1.10 y 1.11: el límite de puntos se aplica después de ordenar
# por caudal promedio, en el sentido que eligió el usuario.
import pytest
from unittest.mock import patch

PARAMS = dict(
    region=None, cod_cuenca=None, cod_subcuenca=None, cod_subsubcuenca=None,
    filtro_null_subcuenca=None, caudal_minimo=None, caudal_maximo=None,
    limit=10, pozo=None, codigo_obra=None, shac=None, apr=None, id_junta=None,
)


async def _sql(**kw):
    capturadas = []

    async def falso(query, params=None, **_):
        capturadas.append(query)
        return []

    with patch("api.routers.puntos_de_medicion.execute_query", side_effect=falso):
        from api.routers.puntos_de_medicion import get_puntos
        await get_puntos(**{**PARAMS, **kw})
    return capturadas[0]


@pytest.mark.asyncio
@pytest.mark.parametrize("orden, sentido", [("max", "DESC"), ("min", "ASC")])
async def test_limite_despues_de_ordenar_por_caudal(orden, sentido):
    sql = await _sql(orden_caudal=orden)
    assert sql.startswith("SELECT TOP 10 ")
    assert sql.rstrip().endswith(f"caudal_promedio {sentido}, UTM_Norte, UTM_Este")
    assert "CASE WHEN caudal_promedio IS NULL THEN 1 ELSE 0 END" in sql


@pytest.mark.asyncio
async def test_sin_orden_no_agrega_order_by_externo():
    sql = await _sql(orden_caudal=None)
    assert sql.rstrip().endswith("WHERE rn = 1")
