/**
 * Lógica pura del rango de fechas de los gráficos (sin React, para poder
 * probarla sola).
 *
 * Las fechas de la API vienen como "AAAA", "AAAA-MM" o "AAAA-MM-DD[...]". Se
 * normalizan a "AAAA-MM-DD" y se comparan como texto: es más rápido que crear
 * un Date por punto y no tiene el problema de zona horaria que describe
 * utils/fechaLocal.js.
 */

export const claveFecha = (s) => {
  const t = String(s ?? '');
  if (t.length === 4) return `${t}-01-01`;
  if (t.length === 7) return `${t}-01`;
  return t.slice(0, 10);
};

export const anioDe = (s) => Number(String(s).slice(0, 4));

const mesesEntre = (desde, hasta) =>
  (anioDe(hasta) * 12 + Number(hasta.slice(5, 7))) -
  (anioDe(desde) * 12 + Number(desde.slice(5, 7)));

/** Primera y última fecha de la serie, ya normalizadas. null si está vacía. */
export const extremos = (claves) => {
  let min = null;
  let max = null;
  for (const raw of claves) {
    if (raw == null) continue;
    const c = claveFecha(raw);
    if (min === null || c < min) min = c;
    if (max === null || c > max) max = c;
  }
  return min === null ? null : { min, max };
};

/** Resta N años a una clave "AAAA-MM-DD" sin pasar por Date. */
export const restarAnios = (clave, n) => {
  const anio = anioDe(clave) - n;
  const resto = clave.slice(4);
  // 29 de febrero en un año no bisiesto
  const bisiesto = (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0;
  return `${String(anio).padStart(4, '0')}${resto === '-02-29' && !bisiesto ? '-02-28' : resto}`;
};

/**
 * Presets ("últimos N años") que de verdad recortan algo: con 8 años de datos
 * "10 años" mostraría lo mismo que "Todo", así que no se ofrece.
 */
export const presetsDisponibles = (ext) => {
  if (!ext) return [];
  const meses = mesesEntre(ext.min, ext.max);
  return [1, 2, 5, 10].filter((n) => meses > n * 12);
};

/**
 * Convierte la selección en un rango de claves.
 *  - { modo: 'preset', n }  -> últimos n años contados desde el último dato
 *  - { modo: 'anios', desde, hasta } -> años calendario completos
 */
export const resolverRango = (ext, seleccion) => {
  if (!ext) return { desdeClave: '', hastaClave: '', desdeAnio: null, hastaAnio: null };

  if (seleccion.modo === 'anios') {
    const desde = Math.max(seleccion.desde, anioDe(ext.min));
    const hasta = Math.min(seleccion.hasta, anioDe(ext.max));
    return {
      desdeClave: `${String(desde).padStart(4, '0')}-01-01`,
      hastaClave: `${String(hasta).padStart(4, '0')}-12-31`,
      desdeAnio: desde,
      hastaAnio: hasta,
    };
  }

  const presets = presetsDisponibles(ext);
  const n = seleccion.n;
  const desdeClave = n === 'todos' || !presets.includes(n) ? ext.min : restarAnios(ext.max, n);
  return {
    desdeClave,
    hastaClave: ext.max,
    desdeAnio: anioDe(desdeClave),
    hastaAnio: anioDe(ext.max),
  };
};

/** Qué preset está activo (el número, 'todos') o null si el rango es manual. */
export const presetActivo = (ext, seleccion) => {
  if (!ext || seleccion.modo !== 'preset') return null;
  return seleccion.n === 'todos' || !presetsDisponibles(ext).includes(seleccion.n)
    ? 'todos'
    : seleccion.n;
};

/** Elige el año de inicio sin dejar el rango al revés: arrastra el de fin. */
export const conDesde = (anio, rango) => ({
  modo: 'anios',
  desde: anio,
  hasta: Math.max(anio, rango.hastaAnio),
});

/** Elige el año de fin sin dejar el rango al revés: arrastra el de inicio. */
export const conHasta = (anio, rango) => ({
  modo: 'anios',
  desde: Math.min(anio, rango.desdeAnio),
  hasta: anio,
});

export const enRango = (fecha, rango) => {
  const c = claveFecha(fecha);
  return c >= rango.desdeClave && c <= rango.hastaClave;
};
