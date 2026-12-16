/* ===========================================================================
   05b — Permisos de la identidad de Synapse sobre el modelo nuevo
   ---------------------------------------------------------------------------
   El linked service AzureSqlDatabase entra con la identidad administrada del
   workspace (SystemAssignedManagedIdentity), cuyo nombre es el del workspace.

   Lo mínimo que necesita el pipeline:
     stg   INSERT (Copy) y ALTER (el TRUNCATE previo a la Copy)
     etl   EXECUTE (los procedimientos) y SELECT (Lookup de control)
   Nada directo sobre dw, dq ni api: los procedimientos son de dbo, igual que
   las tablas, así que escriben en ellas por encadenamiento de propiedad.

   Ejecutar conectado como administrador Entra ID del servidor.
   =========================================================================== */

DECLARE @identidad sysname = N'synapse-aguastransparentes';

IF DATABASE_PRINCIPAL_ID(@identidad) IS NULL
    EXEC (N'CREATE USER [' + @identidad + N'] FROM EXTERNAL PROVIDER');

EXEC (N'GRANT SELECT, INSERT, ALTER ON SCHEMA::stg TO [' + @identidad + N']');
EXEC (N'GRANT EXECUTE, SELECT       ON SCHEMA::etl TO [' + @identidad + N']');
GO

-- Verificación
SELECT pr.name AS principal, pe.permission_name, SCHEMA_NAME(pe.major_id) AS esquema
FROM sys.database_permissions pe
JOIN sys.database_principals pr ON pr.principal_id = pe.grantee_principal_id
WHERE pr.name = N'synapse-aguastransparentes' AND pe.class_desc = 'SCHEMA'
ORDER BY esquema, permission_name;
