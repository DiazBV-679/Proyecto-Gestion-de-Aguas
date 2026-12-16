/* ===========================================================================
   08b — Revertir el corte: la API vuelve a leer las tablas viejas
   ---------------------------------------------------------------------------
   Inverso exacto de 08_corte.sql, en una transacción:
     dw.<vista>        -> stg_compat.<vista>
     dw.<tabla>_old    -> dw.<tabla>
   Después: POST {PUBLIC_API_URL}/api/cache/clear.

   Las tablas viejas no se tocaron durante el corte, así que vuelven tal como
   estaban. El modelo nuevo (dw.Medicion, api.*) sigue cargado y se puede
   volver a cortar con 08 cuando se corrija lo que motivó la reversión.
   =========================================================================== */

SET XACT_ABORT ON;

DECLARE @tablas TABLE (nombre sysname PRIMARY KEY);
INSERT @tablas VALUES (N'Puntos_Mapa'), (N'Series_Tiempo'), (N'Cuenca_Stats'), (N'Filtros_Reactivos_Stats'),
                      (N'Cuencas_Regiones'), (N'Informante'), (N'Usuario'), (N'Usuario_Obra'), (N'Mediciones_full');

DECLARE @problemas nvarchar(max) = N'';
SELECT @problemas += N'dw.' + nombre + N' no es una vista. '
FROM @tablas WHERE OBJECT_ID(N'dw.' + nombre, N'V') IS NULL;
SELECT @problemas += N'Falta dw.' + nombre + N'_old. '
FROM @tablas WHERE OBJECT_ID(N'dw.' + nombre + N'_old', N'U') IS NULL;

IF @problemas <> N''
BEGIN
    RAISERROR (N'Reversión cancelada, no se cambió nada: %s', 16, 1, @problemas);
    RETURN;
END;

BEGIN TRAN;
    DECLARE @nombre sysname = N'', @sql nvarchar(max);
    WHILE 1 = 1
    BEGIN
        SELECT TOP 1 @nombre = nombre FROM @tablas WHERE nombre > @nombre ORDER BY nombre;
        IF @@ROWCOUNT = 0 BREAK;

        SET @sql = N'ALTER SCHEMA stg_compat TRANSFER dw.' + QUOTENAME(@nombre) + N';'
                 + N'EXEC sp_rename N''dw.' + @nombre + N'_old'', N''' + @nombre + N''';';
        EXEC (@sql);
    END;
COMMIT;
GO

SELECT o.name, o.type_desc FROM sys.objects o
WHERE SCHEMA_NAME(o.schema_id) = 'dw'
  AND o.name IN ('Puntos_Mapa','Series_Tiempo','Cuenca_Stats','Filtros_Reactivos_Stats','Cuencas_Regiones',
                 'Informante','Usuario','Usuario_Obra','Mediciones_full')
ORDER BY o.name;
-- Esperado: 9 USER_TABLE.
