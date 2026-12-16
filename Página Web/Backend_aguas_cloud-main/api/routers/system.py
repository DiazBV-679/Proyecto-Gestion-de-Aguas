import logging
from fastapi import APIRouter, HTTPException
from core.database import execute_query
from models.schemas import HealthResponse

router = APIRouter()

# /count y /test-db necesitan un total que el usuario del backend (db_datareader)
# pueda leer. sys.dm_db_partition_stats exige VIEW DATABASE PERFORMANCE STATE (error
# 262 en produccion) y contar dw.Medicion (100 M de filas) es lento; ademas el backend
# lee solo `api`. Se cuentan las obras de api.Obra: sirve de prueba de conexion y de
# total de referencia.
SQL_TOTAL_OBRAS = "SELECT COUNT_BIG(*) AS total FROM api.Obra"


@router.get(
    "/health",
    tags=["System"],
    response_model=HealthResponse,
    summary="Verificación de estado del servicio",
    description="Verifica el estado del servicio API y la conectividad con la base de datos Azure Synapse. Retorna el estado del servicio y de la conexión a base de datos.",
)
async def health_check():
    """Health check endpoint with database connectivity test"""
    try:
        await execute_query("SELECT 1 as test", use_cache=False)
        return {
            "status": "healthy",
            "message": "Water Data API is running",
            "database": "connected",
        }
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail={
                "status": "unhealthy",
                "message": "Water Data API is running but database connection failed",
                "database": "disconnected",
                "error": str(e),
            },
        )


@router.get("/test-db", tags=["System"])
async def test_database_connection():
    """Test database connection with record count"""
    try:
        results = await execute_query(
            SQL_TOTAL_OBRAS
        )
        total = (
            results[0]["total"] if results and results[0]["total"] is not None else None
        )
        if total is None:
            raise HTTPException(
                status_code=503,
                detail={
                    "status": "error",
                    "message": "Table api.Obra not found or has no rows",
                },
            )
        return {
            "status": "success",
            "message": "Database connection successful",
            "total_obras": total,
        }
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Database connection failed: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail={
                "status": "error",
                "message": f"Database connection failed: {str(e)}",
            },
        )


@router.get("/count", tags=["System"])
async def get_obras_count():
    """Obtiene el número total de obras (filas de api.Obra)"""
    try:
        results = await execute_query(
            SQL_TOTAL_OBRAS
        )
        total = (
            results[0]["total"] if results and results[0]["total"] is not None else None
        )
        if total is None:
            raise HTTPException(
                status_code=503,
                detail={"error": "Table api.Obra not found or has no rows"},
            )
        return {"total_obras": total}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error in get_obras_count: {e}")
        raise HTTPException(status_code=500, detail={"error": str(e)})
