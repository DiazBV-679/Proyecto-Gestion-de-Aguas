/* ===========================================================================
   00 — Esquemas del modelo nuevo
   ---------------------------------------------------------------------------
   Diseño: docs/DISENO-DESTINO.md. Orden de ejecución: 00 → 09, una vez.
   Re-ejecutable: nada de lo que hay en esta carpeta hace DROP sobre dw.

     stg   aterrizaje de una entrega, un archivo a la vez (TRUNCATE por archivo)
     etl   control de cargas, reglas de validación y procedimientos
     dq    filas rechazadas, con la fila completa para reprocesar
     dw    el modelo: hecho angosto y dimensiones (convive con las tablas
           actuales de dw hasta el corte, 08_corte.sql)
     api   la capa que lee la API: tablas con grano declarado y vistas.
           Se llama api y no app a propósito: app queda reservado para lo que
           la API escribe (feedback, eventos), que no es de solo lectura.
   =========================================================================== */

IF SCHEMA_ID('stg') IS NULL EXEC('CREATE SCHEMA stg');
IF SCHEMA_ID('etl') IS NULL EXEC('CREATE SCHEMA etl');
IF SCHEMA_ID('dq')  IS NULL EXEC('CREATE SCHEMA dq');
IF SCHEMA_ID('dw')  IS NULL EXEC('CREATE SCHEMA dw');
IF SCHEMA_ID('api') IS NULL EXEC('CREATE SCHEMA api');
GO
