import pytest
from unittest.mock import patch, MagicMock


def test_execute_query_is_coroutine():
    from core.database import execute_query
    import inspect

    assert inspect.iscoroutinefunction(execute_query)


@pytest.mark.asyncio
async def test_execute_query_returns_list_of_dicts():
    mock_row = (42,)
    mock_cursor = MagicMock()
    mock_cursor.description = [("count",)]
    mock_cursor.fetchall.return_value = [mock_row]
    mock_conn = MagicMock()
    mock_conn.cursor.return_value = mock_cursor

    with (
        patch("core.database.get_db_connection", return_value=mock_conn),
        patch("core.database.return_db_connection"),
    ):
        from core.database import execute_query

        result = await execute_query("SELECT 1", use_cache=False)

    assert result == [{"count": 42}]


@pytest.mark.asyncio
async def test_execute_query_retries_on_dead_connection():
    dead_conn = MagicMock()
    dead_conn.cursor.side_effect = Exception("Connection closed")
    fresh_cursor = MagicMock()
    fresh_cursor.description = [("val",)]
    fresh_cursor.fetchall.return_value = [(1,)]
    fresh_conn = MagicMock()
    fresh_conn.cursor.return_value = fresh_cursor

    call_count = 0

    def get_conn():
        nonlocal call_count
        call_count += 1
        return dead_conn if call_count == 1 else fresh_conn

    with (
        patch("core.database.get_db_connection", side_effect=get_conn),
        patch("core.database.create_db_connection", return_value=fresh_conn),
        patch("core.database.return_db_connection"),
    ):
        from core.database import execute_query

        result = await execute_query("SELECT 1", use_cache=False)

    assert result == [{"val": 1}]
    dead_conn.close.assert_called_once()


class TestReintentoDeConexion:
    """La base serverless pausada rechaza el primer login: se reintenta."""

    def _correr(self, efectos):
        import pyodbc
        from core import database

        conn = MagicMock()
        llamadas = []

        def conectar(*args, **kwargs):
            llamadas.append(1)
            efecto = efectos[len(llamadas) - 1]
            if isinstance(efecto, Exception):
                raise efecto
            return conn

        with (
            patch.object(database.pyodbc, "connect", side_effect=conectar),
            patch.object(database, "_get_token_struct", return_value=b""),
            patch.object(database.time, "sleep") as dormir,
        ):
            try:
                resultado = database.create_db_connection()
            except pyodbc.Error as e:
                resultado = e
        return resultado, conn, len(llamadas), dormir

    def test_reintenta_si_la_base_esta_despertando(self):
        import pyodbc

        pausada = pyodbc.OperationalError(
            "HY000", "[Microsoft][ODBC Driver 18] Database 'x' is not currently available. (40613)"
        )
        resultado, conn, llamadas, dormir = self._correr([pausada, pausada, None])
        assert resultado is conn
        assert llamadas == 3
        assert [c.args[0] for c in dormir.call_args_list] == [5, 10]

    def test_no_reintenta_un_error_de_firewall(self):
        import pyodbc

        firewall = pyodbc.OperationalError("42000", "Client with IP address is not allowed (40615)")
        resultado, _, llamadas, dormir = self._correr([firewall, None])
        assert resultado is firewall
        assert llamadas == 1
        dormir.assert_not_called()

    def test_se_rinde_tras_los_intentos(self):
        import pyodbc

        timeout = pyodbc.OperationalError("HYT00", "Login timeout expired")
        resultado, _, llamadas, _ = self._correr([timeout, timeout, timeout, None])
        assert resultado is timeout
        assert llamadas == 3
