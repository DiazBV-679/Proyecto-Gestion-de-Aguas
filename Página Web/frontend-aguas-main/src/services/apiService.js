import { API_ENDPOINTS } from '../constants/apiEndpoints.js';
import { registrarLlamadaApi } from '../utils/analitica.js';

// Espera entre reintentos; crece con cada intento (3 s, 6 s...).
const ESPERA_REINTENTO_MS = 3000;

// /puntos con la base pausada tardó hasta ~70 s en responder.
const TIMEOUT_PUNTOS_MS = 90000;
const REINTENTOS_PUNTOS = 2;

class ApiService {
  constructor(baseUrl, timeout = 30000) {
    this.baseUrl = baseUrl;
    this.timeout = timeout; // Timeout por defecto: 30 segundos
  }

  /**
   * Hace la petición y reintenta las que fallan por motivos pasajeros.
   *
   * La base de datos es serverless y se pausa: la primera consulta tras una
   * pausa puede responder 500 al instante o tardar hasta ~70 s en despertar.
   * `options.timeout` (ms) cambia el límite de esta petición y
   * `options.retries` es cuántas veces reintenta ante timeout, 5xx o caída de
   * red. Un 4xx nunca se reintenta: es un error de la petición.
   */
  async request(endpoint, options = {}) {
    const { timeout = this.timeout, retries = 0, ...fetchOptions } = options;

    for (let intento = 0; ; intento++) {
      const inicio = performance.now();
      try {
        const data = await this._intentar(endpoint, fetchOptions, timeout);
        registrarLlamadaApi(endpoint, { ok: true, status: 200, ms: performance.now() - inicio, intento });
        return data;
      } catch (error) {
        registrarLlamadaApi(endpoint, {
          ok: false,
          // 0 = sin respuesta (timeout o caída de red)
          status: error.response?.status ?? 0,
          ms: performance.now() - inicio,
          intento,
        });
        const pasajero = error.name === 'TimeoutError'
          || error.response?.status >= 500
          || error instanceof TypeError;
        if (!pasajero || intento >= retries) throw error;
        await new Promise(r => setTimeout(r, ESPERA_REINTENTO_MS * (intento + 1)));
      }
    }
  }

  async _intentar(endpoint, options, timeout) {
    const url = `${this.baseUrl}${endpoint}`;

    // Crear AbortController para timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    try {
      // Un GET con solo `accept` es una petición CORS "simple": el navegador no
      // manda el preflight OPTIONS. Con `Content-Type: application/json` o
      // `X-Requested-With` sí lo manda, y es un viaje extra a una instancia que
      // puede estar fría (y que la plataforma de Azure contesta sin cabeceras
      // CORS si el origen no está en su lista). Esos headers solo van cuando hay
      // cuerpo, que es donde sí importan.
      const conCuerpo = options.body !== undefined;
      const response = await fetch(url, {
        headers: {
          'accept': 'application/json',
          ...(conCuerpo && {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          }),
          ...options.headers
        },
        credentials: 'same-origin', // Importante para cookies CSRF si el backend las usa
        signal: controller.signal, // Conectar AbortController
        ...options
      });

      // Limpiar timeout si la petición completa exitosamente
      clearTimeout(timeoutId);

      if (!response.ok) {
        // Intentar parsear el error JSON del backend
        let errorData;
        try {
          errorData = await response.json();
        } catch {
          errorData = { detail: `HTTP error! status: ${response.status}` };
        }

        // Crear un error más informativo
        const error = new Error(errorData.detail || `HTTP error! status: ${response.status}`);
        error.response = {
          status: response.status,
          data: errorData
        };
        throw error;
      }

      const data = await response.json();

      // Validación básica de respuesta
      if (data === null || data === undefined) {
        throw new Error('Respuesta del API inválida: datos vacíos');
      }

      return data;
    } catch (error) {
      // Limpiar timeout en caso de error
      clearTimeout(timeoutId);

      // Manejo especial para errores de timeout
      if (error.name === 'AbortError') {
        const timeoutError = new Error(`Request timeout: La petición a ${endpoint} excedió el tiempo límite de ${timeout}ms`);
        timeoutError.name = 'TimeoutError';
        throw timeoutError;
      }

      // Suprimir completamente console.error para mantener la API confidencial
      // Los errores 404 son normales cuando no hay datos (series de tiempo, etc.)
      // El componente que llama manejará los errores apropiadamente
      throw error;
    }
  }

  // Métodos para cuencas
  async getCuencas() {
    return this.request(API_ENDPOINTS.CUENCAS);
  }

  async getCuencasStats(params = {}) {
    const queryParams = new URLSearchParams();
    if (params.cod_cuenca) queryParams.append('cod_cuenca', params.cod_cuenca);

    // Si cod_subcuenca está presente en params (incluso si es null), agregarlo
    if ('cod_subcuenca' in params) {
      // Si es null (JavaScript null), convertirlo al string "null"
      queryParams.append('cod_subcuenca', params.cod_subcuenca === null ? 'null' : params.cod_subcuenca);
    }

    const queryString = queryParams.toString();
    return this.request(`${API_ENDPOINTS.CUENCAS_STATS}${queryString ? '?' + queryString : ''}`);
  }

  /**
   * Estadísticas de caudal separadas en extracción superficial y subterránea.
   * La desviación estándar no viene acá: se saca de getCuencasStats, que la
   * entrega para la cuenca completa.
   */
  async getCuencasStatsPorTipo(params = {}) {
    const queryParams = new URLSearchParams();
    for (const clave of ['cod_cuenca', 'cod_subcuenca', 'cod_subsubcuenca']) {
      if (params[clave] != null) queryParams.append(clave, params[clave]);
    }
    return this.request(`${API_ENDPOINTS.CUENCAS_STATS_POR_TIPO}?${queryParams.toString()}`);
  }

  async getFiltrosReactivos() {
    return this.request(API_ENDPOINTS.FILTROS_REACTIVOS);
  }

  async getCuencaAnalisisCaudal(cuencaIdentificador) {
    return this.request(`${API_ENDPOINTS.CUENCAS_ANALISIS_CAUDAL}?cuenca_identificador=${cuencaIdentificador}`);
  }

  async getCuencaAnalisisInformantes(cuencaIdentificador) {
    return this.request(`${API_ENDPOINTS.CUENCAS_ANALISIS_INFORMANTES}?cuenca_identificador=${cuencaIdentificador}`);
  }

  async getCuencaSeriesTiempoCaudal(cuencaIdentificador, pozo = null) {
    const pozoParam = pozo !== null ? `&pozo=${pozo}` : '';
    return this.request(`${API_ENDPOINTS.CUENCAS_SERIES_TIEMPO_CAUDAL}?cuenca_identificador=${cuencaIdentificador}${pozoParam}`);
  }

  async getCuencaSeriesTiempoAlturaLinimetrica(cuencaIdentificador, pozo = null) {
    const pozoParam = pozo !== null ? `&pozo=${pozo}` : '';
    return this.request(`${API_ENDPOINTS.CUENCAS_SERIES_TIEMPO_ALTURA_LINIMETRICA}?cuenca_identificador=${cuencaIdentificador}${pozoParam}`);
  }

  // Métodos para subcuencas
  async getSubcuencaAnalisisCaudal(subcuencaIdentificador, cuencaIdentificador = null) {
    let url = `${API_ENDPOINTS.SUBCUENCAS_ANALISIS_CAUDAL}?subcuenca_identificador=${encodeURIComponent(subcuencaIdentificador)}`;
    if (cuencaIdentificador !== null) {
      url += `&cuenca_identificador=${encodeURIComponent(cuencaIdentificador)}`;
    }
    return this.request(url);
  }

  async getSubcuencaAnalisisInformantes(subcuencaIdentificador, cuencaIdentificador = null) {
    let url = `${API_ENDPOINTS.SUBCUENCAS_ANALISIS_INFORMANTES}?subcuenca_identificador=${encodeURIComponent(subcuencaIdentificador)}`;
    if (cuencaIdentificador !== null) {
      url += `&cuenca_identificador=${encodeURIComponent(cuencaIdentificador)}`;
    }
    return this.request(url);
  }

  async getSubcuencaSeriesTiempoCaudal(cuencaIdentificador, subcuencaIdentificador, pozo = null) {
    // Si subcuencaIdentificador es 'sin_registro', pasar 'null' como string
    const subcuencaParam = subcuencaIdentificador === 'sin_registro' ? 'null' : subcuencaIdentificador;
    const pozoParam = pozo !== null ? `&pozo=${pozo}` : '';
    return this.request(`${API_ENDPOINTS.SUBCUENCAS_SERIES_TIEMPO_CAUDAL}?cuenca_identificador=${encodeURIComponent(cuencaIdentificador)}&subcuenca_identificador=${encodeURIComponent(subcuencaParam)}${pozoParam}`);
  }

  async getSubcuencaSeriesTiempoAlturaLinimetrica(cuencaIdentificador, subcuencaIdentificador, pozo = null) {
    // Si subcuencaIdentificador es 'sin_registro', pasar 'null' como string
    const subcuencaParam = subcuencaIdentificador === 'sin_registro' ? 'null' : subcuencaIdentificador;
    const pozoParam = pozo !== null ? `&pozo=${pozo}` : '';
    return this.request(`${API_ENDPOINTS.SUBCUENCAS_SERIES_TIEMPO_ALTURA_LINIMETRICA}?cuenca_identificador=${encodeURIComponent(cuencaIdentificador)}&subcuenca_identificador=${encodeURIComponent(subcuencaParam)}${pozoParam}`);
  }

  // Métodos para puntos
  async getPuntos(queryParams) {
    const params = new URLSearchParams(queryParams);
    return this.request(`${API_ENDPOINTS.PUNTOS}?${params.toString()}`, {
      timeout: TIMEOUT_PUNTOS_MS,
      retries: REINTENTOS_PUNTOS
    });
  }

  // Observación 2.3: varias obras pueden compartir coordenada. Todos los
  // endpoints del panel aceptan `codigo_obra` para ver una obra concreta; sin él,
  // la API usa la obra principal del punto (la de más mediciones), la misma que
  // devuelve /puntos/info en `codigo`.
  _paramsPunto(utmNorte, utmEste, codigoObra) {
    const params = new URLSearchParams({ utm_norte: utmNorte, utm_este: utmEste });
    if (codigoObra) params.append('codigo_obra', codigoObra);
    return params.toString();
  }

  async getPuntoInfo(utmNorte, utmEste, codigoObra = null) {
    return this.request(`${API_ENDPOINTS.PUNTOS_POPUP}?${this._paramsPunto(utmNorte, utmEste, codigoObra)}`);
  }

  async getPuntosEstadisticas(utmNorte, utmEste, codigoObra = null) {
    const ubicacion = { utm_norte: utmNorte, utm_este: utmEste };
    if (codigoObra) ubicacion.codigo_obra = codigoObra;
    return this.request(API_ENDPOINTS.PUNTOS_ESTADISTICAS, {
      method: 'POST',
      body: JSON.stringify([ubicacion])
    });
  }

  async getPuntosSeriesTiempo(utmNorte, utmEste, codigoObra = null) {
    return this.request(`${API_ENDPOINTS.PUNTOS_SERIES_TIEMPO_CAUDAL}?${this._paramsPunto(utmNorte, utmEste, codigoObra)}`);
  }

  async getPuntosSeriesTiempoNivelFreatico(utmNorte, utmEste, codigoObra = null) {
    return this.request(`${API_ENDPOINTS.PUNTOS_SERIES_TIEMPO_NIVEL_FREATICO}?${this._paramsPunto(utmNorte, utmEste, codigoObra)}`);
  }

  // Caudal y nivel freático hora a hora (últimos 60 días con datos), para la predicción por hora.
  async getPuntosSerieHoraria(utmNorte, utmEste, codigoObra = null) {
    return this.request(`${API_ENDPOINTS.PUNTOS_SERIES_TIEMPO_HORARIA}?${this._paramsPunto(utmNorte, utmEste, codigoObra)}`);
  }

  async getPuntosSeriesTiempoTotalizador(utmNorte, utmEste, codigoObra = null) {
    return this.request(`${API_ENDPOINTS.PUNTOS_SERIES_TIEMPO_TOTALIZADOR}?${this._paramsPunto(utmNorte, utmEste, codigoObra)}`);
  }

  async getPuntosSeriesTiempoAlturaLimnimetrica(utmNorte, utmEste, codigoObra = null) {
    return this.request(`${API_ENDPOINTS.PUNTOS_SERIES_TIEMPO_ALTURA_LIMNIMETRICA}?${this._paramsPunto(utmNorte, utmEste, codigoObra)}`);
  }

  async getPuntoExtraccionAnual(utmNorte, utmEste, codigoObra = null) {
    return this.request(`${API_ENDPOINTS.PUNTOS_EXTRACCION_ANUAL}?${this._paramsPunto(utmNorte, utmEste, codigoObra)}`);
  }

  async getPuntoDerechos(utmNorte, utmEste, codigoObra = null) {
    return this.request(`${API_ENDPOINTS.PUNTOS_DERECHOS}?${this._paramsPunto(utmNorte, utmEste, codigoObra)}`);
  }

  // Métodos para SHAC
  async getShacs({ region, cod_cuenca, cod_subcuenca } = {}) {
    const params = new URLSearchParams();
    if (region != null) params.append('region', region);
    if (cod_cuenca != null) params.append('cod_cuenca', cod_cuenca);
    if (cod_subcuenca != null) params.append('cod_subcuenca', cod_subcuenca);
    const qs = params.toString();
    return this.request(qs ? `${API_ENDPOINTS.SHACS}?${qs}` : API_ENDPOINTS.SHACS);
  }

  async getJuntas({ region, cod_cuenca, cod_subcuenca } = {}) {
    const params = new URLSearchParams();
    if (region != null) params.append('region', region);
    if (cod_cuenca != null) params.append('cod_cuenca', cod_cuenca);
    if (cod_subcuenca != null) params.append('cod_subcuenca', cod_subcuenca);
    const qs = params.toString();
    return this.request(qs ? `${API_ENDPOINTS.JUNTAS}?${qs}` : API_ENDPOINTS.JUNTAS);
  }

  // Estadísticas agregadas del sector. No sale de Cuenca_Stats, que no conoce
  // el SHAC, sino de una agregación sobre los puntos del sector.
  async getShacStats(shac) {
    return this.request(`${API_ENDPOINTS.SHACS_STATS}?shac=${encodeURIComponent(shac)}`);
  }

  async getShacSeriesTiempoCaudal(shacIdentificador, pozo = null) {
    const pozoParam = pozo !== null ? `&pozo=${pozo}` : '';
    return this.request(`${API_ENDPOINTS.SHAC_SERIES_TIEMPO_CAUDAL}?shac_identificador=${shacIdentificador}${pozoParam}`);
  }

  async getShacSeriesTiempoAlturaLinimetrica(shacIdentificador, pozo = null) {
    const pozoParam = pozo !== null ? `&pozo=${pozo}` : '';
    return this.request(`${API_ENDPOINTS.SHAC_SERIES_TIEMPO_ALTURA_LINIMETRICA}?shac_identificador=${shacIdentificador}${pozoParam}`);
  }

  // Métodos para usuarios (titulares de derechos)
  async getTopUsuarios(nivel, codigo) {
    // El parámetro depende del nivel: la API acepta exactamente uno.
    const parametro = { cuenca: 'cod_cuenca', subcuenca: 'cod_subcuenca', shac: 'shac' }[nivel];
    if (!parametro) throw new Error(`Nivel de usuarios no reconocido: ${nivel}`);
    return this.request(`${API_ENDPOINTS.USUARIOS_TOP}?${parametro}=${encodeURIComponent(codigo)}`);
  }

  // Métodos para informantes
  async getInformantes(params = {}) {
    const queryParams = new URLSearchParams();

    // Agregar solo los parámetros que están definidos
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        // Manejar el caso especial de 'sin_registro' para subcuencas
        const paramValue = (key === 'cod_subcuenca' && value === 'sin_registro') ? 'null' : value;
        queryParams.append(key, paramValue);
      }
    });

    const queryString = queryParams.toString();
    return this.request(`${API_ENDPOINTS.INFORMANTES}${queryString ? '?' + queryString : ''}`);
  }

  // Métodos para descarga de datos

  // Catálogo de columnas descargables. El backend es la única fuente de verdad
  // de los alias: acá no se conocen los nombres reales de las columnas del DW.
  async getColumnasDescarga() {
    return this.request(API_ENDPOINTS.DESCARGA_COLUMNAS);
  }

  async getPreviewDescarga({ codigoObra, fechaInicio, fechaFin, columnas } = {}) {
    return this.request(
      `${API_ENDPOINTS.DESCARGA_PREVIEW}?${this.#paramsDescarga({ codigoObra, fechaInicio, fechaFin, columnas })}`
    );
  }

  // Devuelve la URL en vez de hacer el fetch: la descarga la resuelve el
  // navegador, que sabe manejar el Content-Disposition y no carga el archivo
  // entero en memoria como haría request(), que además parsea JSON.
  getUrlDescarga({ codigoObra, fechaInicio, fechaFin, columnas, formato } = {}) {
    const params = this.#paramsDescarga({ codigoObra, fechaInicio, fechaFin, columnas });
    return `${this.baseUrl}${API_ENDPOINTS.DESCARGA_ARCHIVO}?${params}&formato=${encodeURIComponent(formato)}`;
  }

  #paramsDescarga({ codigoObra, fechaInicio, fechaFin, columnas }) {
    const queryParams = new URLSearchParams();
    queryParams.append('codigo_obra', codigoObra);
    if (fechaInicio) queryParams.append('fecha_inicio', fechaInicio);
    if (fechaFin) queryParams.append('fecha_fin', fechaFin);
    if (columnas?.length) queryParams.append('columnas', columnas.join(','));
    return queryParams.toString();
  }
}

export default ApiService;