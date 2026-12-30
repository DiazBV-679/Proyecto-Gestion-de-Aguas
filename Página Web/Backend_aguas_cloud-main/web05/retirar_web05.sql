-- Opcional. Detén la API y revisa las dependencias antes de retirar esta instalación.
USE GestionHidrica;
SET XACT_ABORT ON;
BEGIN TRY
 BEGIN TRANSACTION;
 IF OBJECT_ID('web05.Zona','U') IS NULL OR OBJECT_ID('web05.Resumen','U') IS NULL
    OR (SELECT COUNT(*) FROM sys.sql_modules WHERE object_id IN
      (OBJECT_ID('dw.Puntos_Mapa'),OBJECT_ID('dw.Cuencas_Regiones'),OBJECT_ID('dw.Filtros_Reactivos_Stats'),
       OBJECT_ID('api.Obra'),OBJECT_ID('api.Obra_Canal'),OBJECT_ID('api.v_Obra_Derecho'))
      AND definition LIKE '%WEB05_LOCAL_20261227%')<>6
    THROW 51003,'No se reconoce esta instalación completa.',1;
 DROP VIEW dw.Puntos_Mapa,dw.Cuencas_Regiones,dw.Filtros_Reactivos_Stats;
 DROP VIEW api.v_Obra_Derecho,api.Obra_Canal,api.Obra;
 DROP TABLE web05.Zona,web05.Resumen;
 DROP SCHEMA web05;
 COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
