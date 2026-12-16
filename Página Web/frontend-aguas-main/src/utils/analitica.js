/**
 * Analítica de uso (Azure Application Insights), anónima y sin cookies.
 *
 * - Solo se activa si existe PUBLIC_APPINSIGHTS_CONNECTION_STRING en el build.
 *   Sin ella (DGA, desarrollo local) todas las funciones son no-op.
 * - Sin cookies ni almacenamiento: no hay ID persistente, cada carga de página
 *   es una visita nueva. La IP la trunca Application Insights al ingerir.
 * - Se desactivan el rastreo automático de fetch/ajax y los headers de
 *   correlación: las URL de la API llevan coordenadas en la query y los headers
 *   extra romperían CORS. Las llamadas se registran a mano en `registrarLlamadaApi`
 *   sin query string.
 * - Nunca enviar datos personales en `props`: solo valores públicos del mapa
 *   (cuenca, tipo de punto, formato, duraciones).
 */

const CONNECTION_STRING = import.meta.env.PUBLIC_APPINSIGHTS_CONNECTION_STRING;

let appInsights = null;
let iniciando = null;
const pendientes = [];

const sinQuery = (url) => (typeof url === 'string' ? url.split('?')[0].split('#')[0] : url);

export function iniciarAnalitica() {
  if (!CONNECTION_STRING || typeof window === 'undefined' || iniciando) return;

  iniciando = import('@microsoft/applicationinsights-web')
    .then(({ ApplicationInsights }) => {
      const ai = new ApplicationInsights({
        config: {
          connectionString: CONNECTION_STRING,
          disableCookiesUsage: true,
          isStorageUseDisabled: true,
          disableAjaxTracking: true,
          disableFetchTracking: true,
          disableCorrelationHeaders: true,
          enableAutoRouteTracking: false,
          autoTrackPageVisitTime: false,
          enableUnhandledPromiseRejectionTracking: true,
          // Chrome ya no permite el evento `unload` (Permissions Policy) y lo
          // reporta como error en consola. El SDK sigue enviando lo pendiente
          // con `beforeunload` y `pagehide`.
          disablePageUnloadEvents: ['unload'],
          extensionConfig: {
            // Sin esto el SDK pide su configuración remota a js.monitor.azure.com,
            // que la CSP bloquea. No se usa: la configuración es la de arriba.
            AppInsightsCfgSyncPlugin: { blkCdnCfg: true },
          },
        },
      });
      ai.loadAppInsights();
      // La URL de la página puede llevar parámetros: se guarda sin ellos.
      ai.addTelemetryInitializer((item) => {
        if (item.baseData?.uri) item.baseData.uri = sinQuery(item.baseData.uri);
        if (item.baseData?.refUri) item.baseData.refUri = sinQuery(item.baseData.refUri);
        return true;
      });
      ai.trackPageView({ name: 'Mapa' });
      appInsights = ai;
      pendientes.splice(0).forEach((fn) => fn(ai));
    })
    .catch(() => {
      // Un bloqueador de rastreo o una falla de red no debe afectar al mapa.
      iniciando = null;
    });
}

function conSdk(fn) {
  if (!CONNECTION_STRING) return;
  if (appInsights) fn(appInsights);
  else pendientes.push(fn);
}

/** Acción del usuario (filtro aplicado, punto abierto, descarga...). */
export function registrarEvento(nombre, props = {}) {
  conSdk((ai) => ai.trackEvent({ name: nombre }, props));
}

/** Llamada al backend: ruta sin query, estado HTTP y duración. */
export function registrarLlamadaApi(endpoint, { ok, status, ms, intento = 0 }) {
  conSdk((ai) =>
    ai.trackEvent(
      { name: 'llamada_api' },
      { ruta: sinQuery(endpoint), ok, status, ms: Math.round(ms), intento }
    )
  );
}

/** Error capturado por la app (los no capturados los recoge el SDK). */
export function registrarError(error, contexto = {}) {
  conSdk((ai) => ai.trackException({ exception: error, properties: contexto }));
}
