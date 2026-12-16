"""Provincia y comuna salen con nombre (catálogo del MOP), no con el código de la DGA."""
from api.routers.descargas import COLUMNAS_POR_CLAVE
from utils.division_politica import COMUNAS, PROVINCIAS


def test_los_codigos_son_jerarquicos():
    # Misma provincia 1 en dos regiones: no son la misma provincia.
    assert PROVINCIAS[(7, 1)] == "Curicó"
    assert PROVINCIAS[(6, 1)] == "Cachapoal"
    assert COMUNAS[(7, 1, 1)] == "Curicó"
    assert COMUNAS[(6, 3, 5)] == "Marchigüe"


def test_la_descarga_trae_nombres_y_no_codigos():
    for clave, nombre in (("provincia", "Curicó"), ("comuna", "Marchigüe")):
        col = COLUMNAS_POR_CLAVE[clave]
        assert col["tipo"] == "texto"
        assert nombre in col["sql"]
        assert "No informada" in col["sql"]


def test_las_claves_de_la_descarga_no_chocan():
    # La clave numérica de la comuna no debe repetirse entre ternas distintas.
    claves = [r * 10000 + p * 100 + c for (r, p, c) in COMUNAS]
    assert len(claves) == len(set(claves))
    assert all(p < 100 and c < 100 for (_, p, c) in COMUNAS)
