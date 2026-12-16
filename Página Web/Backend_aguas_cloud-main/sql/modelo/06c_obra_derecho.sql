/* ===========================================================================
   06c — Derechos del catálogo por obra, para la API (observaciones 6.2 y 6.3)
   ---------------------------------------------------------------------------
   /puntos/derechos muestra el caudal autorizado del catálogo de Derechos
   Concedidos (dw.Derecho) y ya no el del extracto que viene en cada medición.
   api.Obra trae solo los totales anuales (derecho_permanente_ls,
   derecho_eventual_ls). El gráfico mensual necesita cada derecho con sus
   doce caudales, así que esta vista expone dw.Derecho por la capa api, igual
   que api.v_Obra_Titular expone a los titulares: la API lee api, nunca dw.

   Los caudales salen ya convertidos a L/s con el factor de la unidad de
   origen (etl.Unidad_Caudal). Los derechos no volumétricos (acciones y
   regadores) tienen factor NULL: salen con los *_ls en NULL para que se
   cuenten pero no se sumen, igual que en api.Obra.

   No cambia la versión del esquema: es una vista de solo lectura que el
   pipeline no usa, y PL_Carga_DGA verifica la v7.

   Idempotente; se puede ejecutar antes o después del corte (08).
   =========================================================================== */

CREATE OR ALTER VIEW api.v_Obra_Derecho AS
SELECT d.id_obra,
       d.id_derecho,
       d.codigo_expediente,
       d.n_solicitud,
       d.ejercicio,
       d.es_permanente,
       d.unidad_origen,
       d.factor_ls,
       d.caudal_anual_promedio,
       d.caudal_anual_promedio_ls,
       d.q_enero      * d.factor_ls AS q_enero_ls,
       d.q_febrero    * d.factor_ls AS q_febrero_ls,
       d.q_marzo      * d.factor_ls AS q_marzo_ls,
       d.q_abril      * d.factor_ls AS q_abril_ls,
       d.q_mayo       * d.factor_ls AS q_mayo_ls,
       d.q_junio      * d.factor_ls AS q_junio_ls,
       d.q_julio      * d.factor_ls AS q_julio_ls,
       d.q_agosto     * d.factor_ls AS q_agosto_ls,
       d.q_septiembre * d.factor_ls AS q_septiembre_ls,
       d.q_octubre    * d.factor_ls AS q_octubre_ls,
       d.q_noviembre  * d.factor_ls AS q_noviembre_ls,
       d.q_diciembre  * d.factor_ls AS q_diciembre_ls
FROM dw.Derecho d
WHERE d.id_obra IS NOT NULL;
GO

/* Verificación:
   1) La vista responde y cuadra con los totales de api.Obra.
   2) La identidad de la Function App puede leer el esquema api. Si la
      segunda consulta no devuelve una fila con SELECT sobre api (o el rol
      db_datareader), falta:
          GRANT SELECT ON SCHEMA::api TO [<identidad de la Function App>];  */
SELECT COUNT(*) AS derechos, COUNT(DISTINCT id_obra) AS obras,
       SUM(CASE WHEN es_permanente = 1 THEN caudal_anual_promedio_ls END) AS permanente_ls_vista,
       (SELECT SUM(derecho_permanente_ls) FROM api.Obra)                  AS permanente_ls_api_obra
FROM api.v_Obra_Derecho;

SELECT pr.name AS principal, pr.type_desc, pe.permission_name, pe.class_desc,
       SCHEMA_NAME(CASE WHEN pe.class_desc = 'SCHEMA' THEN pe.major_id END) AS esquema
FROM sys.database_principals pr
LEFT JOIN sys.database_permissions pe ON pe.grantee_principal_id = pr.principal_id
WHERE pr.type IN ('E', 'X')     -- usuarios y grupos de Entra ID
ORDER BY pr.name;
SELECT r.name AS rol, m.name AS miembro
FROM sys.database_role_members rm
JOIN sys.database_principals r ON r.principal_id = rm.role_principal_id
JOIN sys.database_principals m ON m.principal_id = rm.member_principal_id
WHERE r.name IN ('db_datareader', 'db_owner');
