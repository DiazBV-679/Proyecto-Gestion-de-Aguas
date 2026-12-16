"""Series y extracción anual por obra (observación 2.3): forma de la respuesta,
filtro de desbordes y que se lea UNA obra de api.Obra_Dia, no la coordenada."""

import asyncio

import pytest
from fastapi import HTTPException

from api.routers import series_temporales as st


def _falso_execute(respuestas):
    """execute_query falso: la primera llamada resuelve la obra, el resto la serie."""
    llamadas = []
    cola = list(respuestas)

    async def falso(query, params=None, *a, **k):
        llamadas.append((query, params))
        return cola.pop(0)

    return falso, llamadas


def test_serie_de_totalizador(monkeypatch):
    falso, llamadas = _falso_execute(
        [
            [{"id_obra": 42, "codigo": "OB-0000-42"}],
            [
                {"fecha_medicion": "2026-01-02", "totalizador": 120.0},
                {"fecha_medicion": None, "totalizador": 5.0},
            ],
        ]
    )
    monkeypatch.setattr(st, "execute_query", falso)
    r = asyncio.run(
        st.get_totalizador_por_tiempo_por_punto(
            utm_norte=1,
            utm_este=2,
            fecha_inicio="2026-01-01",
            fecha_fin=None,
            codigo_obra=None,
        )
    )

    assert r["total_registros"] == 2
    assert r["totalizador_por_tiempo"][0] == {
        "fecha_medicion": "2026-01-02",
        "totalizador": 120.0,
    }
    assert r["totalizador_por_tiempo"][1]["fecha_medicion"] is None
    q_obra, p_obra = llamadas[0]
    assert "FROM api.Obra" in q_obra and p_obra == [1, 2]
    q, params = llamadas[1]
    assert "FROM api.Obra_Dia" in q and ">= 0" in q  # sin desbordes negativos
    assert params == [42, "2026-01-01"]


def test_serie_de_caudal_de_la_obra_pedida(monkeypatch):
    falso, llamadas = _falso_execute(
        [
            [{"id_obra": 8631, "codigo": "OB-0503-2637"}],
            [{"fecha_medicion": "2026-03-01", "valor": 12.5}],
        ]
    )
    monkeypatch.setattr(st, "execute_query", falso)
    r = asyncio.run(
        st.get_caudal_por_tiempo_por_punto(
            utm_norte=6372212,
            utm_este=342592,
            fecha_inicio=None,
            fecha_fin=None,
            codigo_obra=" OB-0503-2637 ",
        )
    )

    assert r["caudal_por_tiempo"] == [
        {"fecha_medicion": "2026-03-01", "caudal": 12.5, "caudal_promedio": 12.5}
    ]
    q_obra, p_obra = llamadas[0]
    assert "AND codigo = ?" in q_obra and p_obra == [6372212, 342592, "OB-0503-2637"]
    q, params = llamadas[1]
    assert "caudal_suma / caudal_n" in q and "caudal_n > 0" in q and params == [8631]


def test_obra_que_no_esta_en_la_coordenada_da_404(monkeypatch):
    falso, _ = _falso_execute([[]])
    monkeypatch.setattr(st, "execute_query", falso)
    with pytest.raises(HTTPException) as e:
        asyncio.run(
            st.get_extraccion_anual_por_punto(
                utm_norte=1, utm_este=2, codigo_obra="OB-9999-1"
            )
        )
    assert e.value.status_code == 404


def test_extraccion_anual_lee_una_obra(monkeypatch):
    falso, llamadas = _falso_execute(
        [
            [{"id_obra": 7, "codigo": "OB-0000-7"}],
            [
                {
                    "anio": 2025,
                    "totalizador_inicial": 100.0,
                    "totalizador_final": 160.0,
                    "fecha_inicial": "2025-01-01",
                    "fecha_final": "2025-12-31",
                    "dias_con_lectura": 300,
                }
            ],
        ]
    )
    monkeypatch.setattr(st, "execute_query", falso)
    r = asyncio.run(
        st.get_extraccion_anual_por_punto(utm_norte=1, utm_este=2, codigo_obra=None)
    )

    assert r["extraccion_anual"][0]["extraccion_m3"] == 60.0
    q, params = llamadas[1]
    assert "FROM api.Obra_Dia" in q and params == [7]
