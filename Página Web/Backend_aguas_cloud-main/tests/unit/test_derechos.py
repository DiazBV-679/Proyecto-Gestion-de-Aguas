# Backend_aguas_cloud/tests/unit/test_derechos.py
import pytest
from unittest.mock import patch


MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
         "agosto", "septiembre", "octubre", "noviembre", "diciembre"]


def _obra(**kw):
    fila = {"id_obra": 1, "tipo_derecho": None, "volumen_anual": None,
            "titular_principal": None, "primera_medicion": None}
    fila.update({f"caudal_{m}": None for m in MESES})
    fila.update(kw)
    return fila


def _derecho(es_permanente, q_ls, anual_ls, factor=1.0, ejercicio="Permanente y Continuo"):
    fila = {"id_obra": 1, "codigo_expediente": "ND-0101-1", "ejercicio": ejercicio,
            "es_permanente": es_permanente, "unidad_origen": "Lt/s", "factor_ls": factor,
            "caudal_anual_promedio": anual_ls, "caudal_anual_promedio_ls": anual_ls}
    fila.update({f"q_{m}_ls": q_ls for m in MESES})
    return fila


async def _llamar(obras, catalogo):
    with patch("api.routers.derechos.execute_query", side_effect=[obras, catalogo]):
        from api.routers.derechos import get_punto_derechos
        return await get_punto_derechos(utm_norte=6300000, utm_este=350000, codigo_obra=None)


@pytest.mark.asyncio
async def test_get_punto_derechos_extracto_sin_catalogo():
    obra = _obra(tipo_derecho=1, volumen_anual=599184, titular_principal=" JUAN PÉREZ ",
                 caudal_enero=19.0, caudal_junio=9.5)
    result = await _llamar([obra], [])

    assert result["tipo_derecho"] == 1
    assert result["tipo_derecho_label"] == "Consuntivo"
    assert result["usuario_obra"] == "JUAN PÉREZ"
    assert result["volumen_anual"] == 599184
    assert result["caudal_mensual"]["enero"] == 19.0
    assert result["catalogo"] is None
    assert result["caudal_autorizado"]["fuente"] == "extracto"
    assert result["caudal_autorizado"]["mensual_ls"]["junio"] == 9.5


@pytest.mark.asyncio
async def test_get_punto_derechos_catalogo_es_la_fuente_del_caudal_autorizado():
    obra = _obra(tipo_derecho=2, caudal_enero=99.0)
    catalogo = [
        _derecho(True, 10.0, 10.0),
        _derecho(True, 5.0, 5.0),
        _derecho(False, 2.0, 2.0, ejercicio="Eventual y Continuo"),
        _derecho(True, None, None, factor=None),  # acciones: se cuenta, no se suma
    ]
    result = await _llamar([obra], catalogo)

    cat = result["catalogo"]
    assert cat["n_derechos"] == 4
    assert cat["n_no_volumetricos"] == 1
    assert cat["permanente_ls"] == 15.0
    assert cat["eventual_ls"] == 2.0
    assert cat["mensual_permanente_ls"]["marzo"] == 15.0
    assert cat["mensual_eventual_ls"]["marzo"] == 2.0
    assert cat["ejercicios"] == ["Eventual y Continuo", "Permanente y Continuo"]
    assert result["caudal_autorizado"]["fuente"] == "catalogo"
    assert result["caudal_autorizado"]["mensual_ls"]["enero"] == 17.0
    # El extracto se sigue devolviendo tal cual, por compatibilidad
    assert result["caudal_mensual"]["enero"] == 99.0


@pytest.mark.asyncio
async def test_get_punto_derechos_catalogo_solo_no_volumetrico_cae_al_extracto():
    obra = _obra(caudal_enero=3.0)
    result = await _llamar([obra], [_derecho(True, None, None, factor=None)])

    assert result["catalogo"]["n_no_volumetricos"] == 1
    assert result["catalogo"]["permanente_ls"] is None
    assert result["caudal_autorizado"]["fuente"] == "extracto"


@pytest.mark.asyncio
async def test_get_punto_derechos_es_de_la_obra_pedida_no_de_la_coordenada():
    # Observación 2.3: con dos obras en la coordenada, el catálogo se lee solo
    # para la obra elegida, no para todas las del punto.
    llamadas = []
    respuestas = [
        [_obra(id_obra=8631, tipo_derecho=1, titular_principal="SEGUNDA")],
        [_derecho(True, 4.0, 4.0)],
    ]

    async def falso(query, params=None, *a, **k):
        llamadas.append((query, params))
        return respuestas.pop(0)

    with patch("api.routers.derechos.execute_query", side_effect=falso):
        from api.routers.derechos import get_punto_derechos
        result = await get_punto_derechos(
            utm_norte=6372212, utm_este=342592, codigo_obra="OB-0503-2637"
        )

    assert result["usuario_obra"] == "SEGUNDA"
    assert result["catalogo"]["permanente_ls"] == 4.0
    q_obra, p_obra = llamadas[0]
    assert "AND codigo = ?" in q_obra and p_obra == [6372212, 342592, "OB-0503-2637"]
    q_cat, p_cat = llamadas[1]
    assert "WHERE v.id_obra = ?" in q_cat and p_cat == [8631]


@pytest.mark.asyncio
async def test_get_punto_derechos_tipo_ausente_es_no_informado():
    result = await _llamar([_obra()], [_derecho(True, 1.0, 1.0)])

    assert result["tipo_derecho"] is None
    assert result["tipo_derecho_label"] == "No informado"


@pytest.mark.asyncio
async def test_get_punto_derechos_404_cuando_el_punto_no_existe():
    from fastapi import HTTPException

    with patch("api.routers.derechos.execute_query", side_effect=[[], []]):
        from api.routers.derechos import get_punto_derechos

        with pytest.raises(HTTPException) as exc_info:
            await get_punto_derechos(utm_norte=0, utm_este=0, codigo_obra=None)

    assert exc_info.value.status_code == 404


@pytest.mark.asyncio
async def test_get_punto_derechos_404_cuando_no_hay_ningun_dato_de_derecho():
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as exc_info:
        await _llamar([_obra()], [])

    assert exc_info.value.status_code == 404


@pytest.mark.asyncio
async def test_get_cuenca_derechos_aggregates():
    mock_row = {
        "puntos_con_derechos": 5,
        "volumen_anual_total": 1000000,
        "caudal_enero_sum": 50.0,
        "caudal_febrero_sum": 50.0,
        "caudal_marzo_sum": 50.0,
        "caudal_abril_sum": 40.0,
        "caudal_mayo_sum": 30.0,
        "caudal_junio_sum": 20.0,
        "caudal_julio_sum": 20.0,
        "caudal_agosto_sum": 25.0,
        "caudal_septiembre_sum": 35.0,
        "caudal_octubre_sum": 40.0,
        "caudal_noviembre_sum": 45.0,
        "caudal_diciembre_sum": 50.0,
    }

    with patch("api.routers.derechos.execute_query", return_value=[mock_row]):
        from api.routers.derechos import get_cuenca_derechos

        result = await get_cuenca_derechos(cod_cuenca=401)

    assert result["puntos_con_derechos"] == 5
    assert result["volumen_anual_total"] == 1000000
    assert result["caudal_mensual_suma"]["enero"] == 50.0


@pytest.mark.asyncio
async def test_get_cuenca_derechos_empty_returns_zeros():
    with patch(
        "api.routers.derechos.execute_query", return_value=[{"puntos_con_derechos": 0}]
    ):
        from api.routers.derechos import get_cuenca_derechos

        result = await get_cuenca_derechos(cod_cuenca=999)

    assert result["puntos_con_derechos"] == 0
    assert result["caudal_mensual_suma"]["enero"] == 0


@pytest.mark.asyncio
async def test_tipo_derecho_unknown_label():
    result = await _llamar([_obra(tipo_derecho=99, volumen_anual=0)], [])

    assert result["tipo_derecho_label"] == "Desconocido"


@pytest.mark.asyncio
async def test_get_subcuenca_derechos_aggregates():
    mock_row = {
        "puntos_con_derechos": 3,
        "volumen_anual_total": 500000,
        "caudal_enero_sum": 25.0,
        "caudal_febrero_sum": 25.0,
        "caudal_marzo_sum": 25.0,
        "caudal_abril_sum": 20.0,
        "caudal_mayo_sum": 15.0,
        "caudal_junio_sum": 10.0,
        "caudal_julio_sum": 10.0,
        "caudal_agosto_sum": 12.0,
        "caudal_septiembre_sum": 17.0,
        "caudal_octubre_sum": 20.0,
        "caudal_noviembre_sum": 22.0,
        "caudal_diciembre_sum": 25.0,
    }

    with patch("api.routers.derechos.execute_query", return_value=[mock_row]):
        from api.routers.derechos import get_subcuenca_derechos

        result = await get_subcuenca_derechos(cod_cuenca=401, cod_subcuenca=4011)

    assert result["puntos_con_derechos"] == 3
    assert result["volumen_anual_total"] == 500000
    assert result["caudal_mensual_suma"]["enero"] == 25.0
    assert result["caudal_mensual_suma"]["junio"] == 10.0
