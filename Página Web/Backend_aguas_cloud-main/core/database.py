import asyncio
import os
import struct
import time
import logging
import pyodbc
from azure.identity import DefaultAzureCredential
from queue import Queue, Empty
from typing import List, Dict, Optional
from core.cache_manager import (
    memory_cache,
    cache_timestamps,
    get_cache_key,
    is_cache_valid,
    CACHE_TTL_DEFAULT,
)

connection_pool: Optional[Queue] = None
POOL_SIZE = 10  # tope de conexiones que se guardan para reutilizar
# Conexiones que se abren al arrancar la instancia. Cada una cuesta de 0,3 a 1 s
# (login con token Entra, región distinta a la base) y en Functions Flex cada
# instancia nueva corre el arranque: con 10 en serie eran ~2,5 s por instancia.
# El resto se abre bajo demanda y vuelve al pool al terminar (hasta POOL_SIZE).
POOL_PRECALENTADO = 2

SQL_COPT_SS_ACCESS_TOKEN = 1256
_credential = DefaultAzureCredential()


def _get_token_struct() -> bytes:
    token = _credential.get_token("https://database.windows.net/.default").token
    token_bytes = token.encode("utf-16-le")
    return struct.pack(f"<I{len(token_bytes)}s", len(token_bytes), token_bytes)


# Errores de Azure SQL que pasan solos. La base es serverless: tras una pausa
# el primer login falla mientras despierta (40613) o agota su timeout. Los
# demás (credenciales 18456, firewall 40615, sintaxis) no se reintentan: no
# cambian por esperar.
_MARCAS_TRANSITORIAS = (
    "40613",  # base no disponible (pausada o despertando)
    "40197",  # error del servicio, reintentable
    "40501",  # servicio ocupado
    "49918", "49919", "49920",  # sin recursos para atender la petición
    "HYT00",  # login timeout
    "Login timeout expired",
    "08S01",  # falla de enlace de comunicación
)
INTENTOS_CONEXION = 3
ESPERA_CONEXION_S = 5  # crece con cada intento: 5 s, 10 s


def _es_transitorio(error: Exception) -> bool:
    texto = str(error)
    return any(marca in texto for marca in _MARCAS_TRANSITORIAS)


def create_db_connection():
    server = os.getenv("SYNAPSE_SERVER")
    database = os.getenv("SYNAPSE_DATABASE")
    connection_string = (
        f"DRIVER={{ODBC Driver 18 for SQL Server}};"
        f"SERVER={server};DATABASE={database};"
        "Encrypt=yes;TrustServerCertificate=no;Connection Timeout=30;"
    )
    for intento in range(1, INTENTOS_CONEXION + 1):
        try:
            return pyodbc.connect(
                connection_string,
                attrs_before={SQL_COPT_SS_ACCESS_TOKEN: _get_token_struct()},
            )
        except pyodbc.Error as e:
            if intento == INTENTOS_CONEXION or not _es_transitorio(e):
                raise
            espera = ESPERA_CONEXION_S * intento
            logging.warning(
                f"Conexión a la base falló ({e}); reintento {intento}/"
                f"{INTENTOS_CONEXION - 1} en {espera}s (¿base pausada?)"
            )
            time.sleep(espera)


def get_db_connection():
    global connection_pool
    if connection_pool is None:
        return create_db_connection()
    try:
        # Sin espera: si no hay una conexión libre se abre otra al instante.
        # Esperar 5 s a que alguien devolviera una era peor que abrir una nueva.
        return connection_pool.get_nowait()
    except Empty:
        return create_db_connection()


def return_db_connection(conn):
    global connection_pool
    if connection_pool is None:
        conn.close()
        return
    try:
        if not connection_pool.full():
            connection_pool.put_nowait(conn)
        else:
            conn.close()
    except Exception:
        conn.close()


def _execute_query_sync(
    query: str, params: List = None, use_cache: bool = True, ttl: int = None
) -> List[Dict]:
    effective_ttl = ttl if ttl is not None else CACHE_TTL_DEFAULT
    cache_key = get_cache_key(query, params)

    if use_cache:
        if cache_key in memory_cache and is_cache_valid(cache_key, ttl=effective_ttl):
            logging.info(f"Cache hit for query: {query[:50]}...")
            return memory_cache[cache_key]

    conn = get_db_connection()
    try:
        start_time = time.time()
        try:
            cursor = conn.cursor()
            if params:
                cursor.execute(query, params)
            else:
                cursor.execute(query)
        except Exception:
            # Dead connection — retry once with fresh connection
            conn.close()
            conn = create_db_connection()
            cursor = conn.cursor()
            if params:
                cursor.execute(query, params)
            else:
                cursor.execute(query)

        columns = [col[0] for col in cursor.description]
        results = cursor.fetchall()
        result_list = [dict(zip(columns, row)) for row in results]
        cursor.close()

        execution_time = time.time() - start_time
        logging.info(
            f"Query executed in {execution_time:.3f}s, returned {len(result_list)} rows"
        )

        if use_cache and result_list:
            memory_cache[cache_key] = result_list
            cache_timestamps[cache_key] = time.time()

        return result_list
    finally:
        return_db_connection(conn)


async def execute_query(
    query: str, params: List = None, use_cache: bool = True, ttl: int = None
) -> List[Dict]:
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(
        None,
        lambda: _execute_query_sync(query, params=params, use_cache=use_cache, ttl=ttl),
    )
