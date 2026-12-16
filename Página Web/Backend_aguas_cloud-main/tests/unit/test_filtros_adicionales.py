from datetime import date

from api.routers.puntos_de_medicion import sql_filtros_adicionales

VACIO = {
    "canal_transmision": None, "tipo_derecho": None, "habilitada": None, "con_derecho": None,
    "parte_junta": None, "representa_junta": None, "ultima_medicion_desde": None,
}


def test_sin_filtros_no_agrega_nada():
    assert sql_filtros_adicionales(VACIO) == ("", [])


def test_filtros_de_puntos_mapa_van_directos():
    sql, params = sql_filtros_adicionales({**VACIO, "canal_transmision": 0, "parte_junta": True})
    assert "pm.CANAL_TRANSMISION = ?" in sql and "pm.PARTE_JUNTA = ?" in sql
    assert "api.Obra" not in sql
    assert params == [0, 1]


def test_filtros_de_obra_comparten_un_solo_exists_por_codigo():
    sql, params = sql_filtros_adicionales(
        {**VACIO, "habilitada": False, "con_derecho": False, "ultima_medicion_desde": date(2026, 1, 1)}
    )
    assert sql.count("EXISTS") == 1
    assert "ob.codigo = pm.codigo" in sql
    assert "ob.n_derechos = 0" in sql
    assert params == [0, date(2026, 1, 1)]


def test_provincia_y_comuna_filtran_por_codigo_de_la_dga():
    sql, params = sql_filtros_adicionales({**VACIO, "provincia": 1, "comuna": 5})
    assert "pm.Provincia = ?" in sql and "pm.Comuna = ?" in sql
    assert params == [1, 5]


def test_provincia_y_comuna_exigen_a_sus_padres():
    import pytest
    from fastapi import HTTPException
    from api.routers.puntos_de_medicion import filtros_adicionales

    base = dict(canal_transmision=None, tipo_derecho=None, habilitada=None, con_derecho=None,
                parte_junta=None, representa_junta=None, ultima_medicion_desde=None)
    with pytest.raises(HTTPException) as e:
        filtros_adicionales(**base, region=None, provincia=1, comuna=None)
    assert e.value.status_code == 400
    with pytest.raises(HTTPException):
        filtros_adicionales(**base, region=7, provincia=None, comuna=2)
    ok = filtros_adicionales(**base, region=7, provincia=1, comuna=2)
    assert ok["provincia"] == 1 and ok["comuna"] == 2
