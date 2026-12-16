// Nombre de una junta de vigilancia para mostrar (observaciones 1.2 y 5.3).
//
// El nombre sale del catálogo de juntas de la DGA, que no cubre todas las
// regiones. Donde falta se muestra el código, pero diciendo que es un código:
// "Junta 12" a secas se leía como si fuera el nombre.
export const etiquetaJunta = (idJunta, nombreJunta) => {
  const nombre = typeof nombreJunta === 'string' ? nombreJunta.trim() : '';
  if (nombre) return nombre;
  if (idJunta == null || idJunta === '') return null;
  return `Código ${Number(idJunta)} (sin nombre en el catálogo)`;
};
