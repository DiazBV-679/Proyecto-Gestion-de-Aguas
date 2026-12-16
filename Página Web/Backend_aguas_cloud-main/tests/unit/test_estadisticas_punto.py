# Observación 2.3: las estadísticas del punto salen de las mediciones, no de
# medias diarias, y un punto con varias obras se combina con la fórmula de Chan.
import statistics
import pytest
from unittest.mock import patch


def _agregado(valores, prefijo="caudal"):
    """Lo que guarda api.Obra para una obra: n, suma, M2, mín y máx."""
    media = sum(valores) / len(valores)
    return {
        f"{prefijo}_n": len(valores),
        f"{prefijo}_suma": sum(valores),
        f"{prefijo}_m2": sum((x - media) ** 2 for x in valores),
        f"{prefijo}_min": min(valores),
        f"{prefijo}_max": max(valores),
    }


def _obra(id_obra, caudal=None):
    fila = {"id_obra": id_obra}
    for p in ("caudal", "altura", "nivel"):
        fila.update({f"{p}_n": 0, f"{p}_suma": None, f"{p}_m2": None, f"{p}_min": None, f"{p}_max": None})
    if caudal:
        fila.update(_agregado(caudal))
    return fila


def test_chan_igual_al_calculo_directo_sobre_las_mediciones():
    from api.routers.puntos_de_medicion import _combinar_obras

    a = [0.0, 12.5, 13.0, 11.8, 40.0]
    b = [9.0, 9.5, 10.2]
    stats = _combinar_obras([_obra(1, a), _obra(2, b)], "caudal")
    todas = a + b

    assert stats["total_registros"] == len(todas)
    assert stats["promedio"] == round(statistics.mean(todas), 2)
    assert stats["desviacion_estandar"] == round(statistics.stdev(todas), 2)
    assert stats["minimo"] == 0.0
    assert stats["maximo"] == 40.0


def test_sin_mediciones_no_hay_bloque():
    from api.routers.puntos_de_medicion import _combinar_obras

    assert _combinar_obras([_obra(1)], "caudal") is None


@pytest.mark.asyncio
async def test_respuesta_con_fechas_de_la_metrica():
    respuestas = [
        [{**_obra(7, [1.0, 2.0, 3.0]), "codigo": "OB-0000-7"}],
        [{"caudal_primera": "2020-12-10", "caudal_ultima": "2026-03-28",
          "altura_primera": None, "altura_ultima": None,
          "nivel_primera": None, "nivel_ultima": None}],
    ]
    with patch("api.routers.puntos_de_medicion.execute_query", side_effect=respuestas):
        from api.routers.puntos_de_medicion import _estadisticas_punto
        r = await _estadisticas_punto(6300000, 350000)

    assert r["caudal"]["total_registros"] == 3
    assert r["codigo_obra"] == "OB-0000-7"
    assert r["caudal"]["primera_fecha"] == "2020-12-10"
    assert r["caudal"]["ultima_fecha"] == "2026-03-28"
    assert "altura_limnimetrica" not in r and "nivel_freatico" not in r


@pytest.mark.asyncio
async def test_codigo_obra_filtra_y_404_si_no_esta_en_la_coordenada():
    from fastapi import HTTPException
    llamadas = []

    async def falso(query, params=None, *a, **k):
        llamadas.append((query, params))
        return []

    with patch("api.routers.puntos_de_medicion.execute_query", side_effect=falso):
        from api.routers.puntos_de_medicion import _estadisticas_punto
        with pytest.raises(HTTPException) as e:
            await _estadisticas_punto(6372212, 342592, "OB-0503-2637")
        assert e.value.status_code == 404
        # sin código y sin obras: respuesta vacía, como antes
        assert await _estadisticas_punto(1, 2) == {"utm_norte": 1, "utm_este": 2}

    q, params = llamadas[0]
    assert "AND codigo = ?" in q and params == [6372212, 342592, "OB-0503-2637"]
    assert "TOP 1" in q and "n_mediciones DESC" in q
