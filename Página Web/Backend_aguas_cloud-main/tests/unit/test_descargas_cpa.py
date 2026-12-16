"""La descarga solo trae derechos del catálogo (CPA), no los del extracto."""
from api.routers.descargas import COLUMNAS_POR_CLAVE, TABLA


def test_la_descarga_no_ofrece_los_derechos_del_extracto():
    assert "tipo_derecho" not in COLUMNAS_POR_CLAVE
    assert "volumen_anual" not in COLUMNAS_POR_CLAVE
    for c in COLUMNAS_POR_CLAVE.values():
        assert "TIPO_DERECHO" not in c["sql"]
        assert "VOLUMEN_ANUAL" not in c["sql"]


def test_las_columnas_de_derechos_salen_del_catalogo():
    claves = {k for k, c in COLUMNAS_POR_CLAVE.items() if c["grupo"] == "Derechos"}
    assert claves == {"cpa_permanente_ls", "cpa_eventual_ls", "cpa_ejercicio"}
    for k in claves:
        sql = COLUMNAS_POR_CLAVE[k]["sql"]
        assert "api.Obra" in sql or "api.v_Obra_Derecho" in sql
        assert f"{TABLA}.CODIGO" in sql  # correlación calificada
