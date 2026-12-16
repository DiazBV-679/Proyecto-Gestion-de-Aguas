import { FILTER_CONFIG } from '../constants/apiEndpoints.js';
import { getNombreRegion, getOrdenRegion } from '../constants/regionesChile.js';
import { calcularFechasPredefinidas } from './fechasPredefinidas.js';
import { validateWhitelist, validateNumber } from './sanitize.js';

// Constantes de validación
const ALLOWED_POZO_VALUES = ['true', 'false', ''];
const ALLOWED_FILTRO_NULL_VALUES = ['true', 'false'];

export const buildQueryParams = (filtros, datosOriginales) => {
  const cuencaCod = datosOriginales.find(
    d => d.nom_cuenca === filtros.cuenca
  )?.cod_cuenca;

  let subcuencaCod;

  if (filtros.subcuenca === 'No registrada') {
    subcuencaCod = null;
  } else {
    subcuencaCod = datosOriginales.find(
      d => d.nom_subcuenca === filtros.subcuenca
    )?.cod_subcuenca;
  }

  const queryParams = new URLSearchParams();

  // Filtros soportados por la API con validación

  // Región: validar que sea un número
  if (filtros.region) {
    const regionValidada = validateNumber(filtros.region, null);
    if (regionValidada !== null) {
      queryParams.append("region", String(regionValidada));
    }
  }

  // Provincia y comuna: los códigos de la DGA son jerárquicos, así que solo van con su padre (la API
  // responde 400 si faltan). Un cambio de región o de provincia ya los vacía en useFilterLogic.
  if (filtros.region && filtros.provincia) {
    const provincia = validateNumber(filtros.provincia, null);
    if (provincia !== null) {
      queryParams.append("provincia", String(provincia));
      const comuna = filtros.comuna ? validateNumber(filtros.comuna, null) : null;
      if (comuna !== null) queryParams.append("comuna", String(comuna));
    }
  }

  if (cuencaCod !== undefined) {
    queryParams.append("cod_cuenca", String(cuencaCod));
  }

  if (filtros.subcuenca === 'No registrada') {
    // Validar que solo sea 'true' o 'false'
    const filtroNullValidado = validateWhitelist('true', ALLOWED_FILTRO_NULL_VALUES, 'true');
    queryParams.append("filtro_null_subcuenca", filtroNullValidado);
  } else if (subcuencaCod !== undefined) {
    queryParams.append("cod_subcuenca", String(subcuencaCod));
  }

  if (filtros.subsubcuenca) {
    const subsubcuencaCod = datosOriginales.find(d =>
      d.nom_subsubcuenca === filtros.subsubcuenca &&
      (!filtros.cuenca || d.nom_cuenca === filtros.cuenca) &&
      (!filtros.subcuenca || filtros.subcuenca === 'No registrada' || d.nom_subcuenca === filtros.subcuenca)
    )?.cod_subsubcuenca;
    if (subsubcuencaCod != null) queryParams.append("cod_subsubcuenca", String(subsubcuencaCod));
  }

  // Tope de seguridad. No es un filtro del usuario: la API recorta a 120 si no
  // recibe límite, y el mapa debe mostrar todas las obras de la selección.
  queryParams.append("limit", String(FILTER_CONFIG.DEFAULT_LIMIT_MAX));

  // Filtro de tipo de punto (pozo) - validar contra whitelist
  if (filtros.pozo !== undefined && filtros.pozo !== "") {
    const pozoValidado = validateWhitelist(
      String(filtros.pozo),
      ALLOWED_POZO_VALUES,
      ''
    );
    if (pozoValidado !== '') {
      queryParams.append("pozo", pozoValidado);
    }
  }

  // Filtro de código de obra
  if (filtros.codigo_obra) {
    queryParams.append("codigo_obra", String(filtros.codigo_obra).trim());
  }

  // Filtro SHAC
  if (filtros.shac) {
    queryParams.append("shac", String(filtros.shac));
  }

  // Filtro APR
  if (filtros.apr !== undefined && filtros.apr !== "") {
    queryParams.append("apr", String(filtros.apr));
  }

  // Filtro Junta
  if (filtros.id_junta) {
    queryParams.append("id_junta", String(filtros.id_junta));
  }

  // Más filtros. Cada uno se valida contra sus valores permitidos antes de salir.
  const permitido = (valor, lista) => validateWhitelist(String(valor), lista, '');
  const agregar = (nombre, valor) => { if (valor !== '') queryParams.append(nombre, valor); };

  if (filtros.canal_transmision !== undefined && filtros.canal_transmision !== '') {
    agregar('canal_transmision', permitido(filtros.canal_transmision, ['0', '1', '2']));
  }
  for (const nombre of ['habilitada', 'con_derecho', 'parte_junta', 'representa_junta']) {
    if (filtros[nombre]) agregar(nombre, permitido(filtros[nombre], ['true', 'false']));
  }
  for (const nombre of ['caudal_minimo', 'caudal_maximo']) {
    if (filtros[nombre] !== undefined && filtros[nombre] !== '') {
      const n = validateNumber(String(filtros[nombre]).replace(',', '.'), null);
      if (n !== null && n >= 0) queryParams.append(nombre, String(n));
    }
  }
  if (filtros.ultima_medicion) {
    const desde = fechaUltimaMedicionDesde(filtros.ultima_medicion);
    if (desde) queryParams.append('ultima_medicion_desde', desde);
  }

  return queryParams;
};

/** Convierte la opción de "Última medición" en la fecha (YYYY-MM-DD) desde la que se pide. */
export const OPCIONES_ULTIMA_MEDICION = [
  { value: '30d', label: 'En los últimos 30 días', dias: 30 },
  { value: '1a', label: 'En el último año', dias: 365 },
  { value: '3a', label: 'En los últimos 3 años', dias: 3 * 365 },
];

export const fechaUltimaMedicionDesde = (opcion, hoy = new Date()) => {
  const o = OPCIONES_ULTIMA_MEDICION.find(x => x.value === opcion);
  if (!o) return null;
  const d = new Date(hoy);
  d.setDate(d.getDate() - o.dias);
  const dos = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
};

export const getFilteredOptions = (datosOriginales, filtros) => {
  // Obtener códigos únicos y mapearlos a objetos con código y nombre
  const codigosRegionesUnicas = [...new Set(datosOriginales.map(d => d.cod_region))];
  // Orden geográfico Norte → Sur, no por código (ver ORDEN_REGIONES_NS)
  const regionesUnicas = codigosRegionesUnicas
    .slice()
    .sort((a, b) => getOrdenRegion(a) - getOrdenRegion(b))
    .map(codigo => ({
      value: codigo,
      label: getNombreRegion(codigo)
    }));

  const cuencasFiltradas = datosOriginales
    .filter(d => !filtros.region || d.cod_region.toString() === filtros.region)
    .map(d => d.nom_cuenca);

  const cuencasUnicas = [...new Set(cuencasFiltradas)];

  const subcuencasFiltradas = datosOriginales
    .filter(d =>
      (!filtros.region || d.cod_region.toString() === filtros.region) &&
      (!filtros.cuenca || d.nom_cuenca === filtros.cuenca)
    )
    .map(d => d.nom_subcuenca ?? 'No registrada');

  const subcuencasUnicas = [...new Set(subcuencasFiltradas)];

  // Subsubcuencas: solo con una cuenca elegida (sin ella serían miles de opciones).
  const subsubcuencasUnicas = filtros.cuenca
    ? [...new Set(
        datosOriginales
          .filter(d =>
            (!filtros.region || d.cod_region.toString() === filtros.region) &&
            d.nom_cuenca === filtros.cuenca &&
            (!filtros.subcuenca || filtros.subcuenca === 'No registrada' || d.nom_subcuenca === filtros.subcuenca) &&
            d.nom_subsubcuenca
          )
          .map(d => d.nom_subsubcuenca)
      )]
    : [];

  return {
    regionesUnicas,
    cuencasUnicas,
    subcuencasUnicas,
    subsubcuencasUnicas
  };
};
