import Cargando from '../UI/Cargando.jsx';
import { ButtonOpenCloseSidebar } from '../Buttons/ButtonOpenCloseSidebar';
import { EstadisticBox } from '../UI/EstadisticBox';
import { PuntoGraphicsLoadingSkeleton } from '../UI/ChartSkeleton';
import { ModalDetalles } from '../UI/ModalDetalles';
import ModalDescargaDatos from '../UI/ModalDescargaDatos';
import { useState, useEffect } from 'react';
import SingleTimeSeriesChart from '../charts/SingleTimeSeriesChart';
import { COLOR } from '../charts/base/tema';
import DerechosTab from './DerechosTab';
import PrediccionNivelFreatico from './PrediccionNivelFreatico';
import { filterByMinYear } from '../../utils/timeConstants';
import { getTiposTransmision, TIPO_TRANSMISION_LABEL } from '../../constants/tipoTransmision';
import { getUTMParaMostrar, formatUTM } from '../../utils/utmConverter.js';
import { etiquetaJunta } from '../../utils/junta';
import { getNombreRegion } from '../../constants/regionesChile';
import { getNombreProvincia, getNombreComuna } from '../../constants/divisionPolitica';
import { parseFechaLocal } from '../../utils/fechaLocal';
import { useFocoAlMontar } from '../../hooks/useFocoAlMontar.js';

// Catálogos del diccionario de datos de la DGA (docs/Diccionario Datos_MEE_Choapa_DGA.xlsx).
const NATURALEZA = { 1: 'Subterránea', 2: 'Superficial' };
const ESTADO_OBRA = { 0: 'Bloqueada', 1: 'Activa' };
const TIPO_OBRA = { 1: 'Pozo', 2: 'Noria', 3: 'Dren', 4: 'Pozo zanja', 5: 'Puntera', 6: 'Otra' };

const fmtNumero = (n) => new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(n);
const fmtFecha = (iso) =>
  iso
    ? parseFechaLocal(iso).toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '')
    : null;

export default function SidebarPunto({
  analisisPuntoSeleccionado,
  analisisPuntoSeleccionadoLoading,
  graphicsPuntosLoading,
  graficosPuntosData,
  loadPuntosGraphics,
  loadPuntoAnalysis,
  setRightSidebarAbiertoPunto,
  apiService
}) {

  const { analisis = {}, punto = {} } = analisisPuntoSeleccionado ?? {};

  // Extraer datos de caudal y nivel freático/altura según la estructura
  const caudal = analisis?.caudal || {};
  const nivelFreatico = analisis?.nivel_freatico;
  const alturaLimnimetrica = analisis?.altura_limnimetrica;

  // El punto ya viene con zone_used desde convertPuntoUTMtoLatLon (useFilterLogic)
  const utmPunto = formatUTM(getUTMParaMostrar(punto));

  // Observación 2.3: varias obras pueden compartir coordenada. El panel muestra UNA:
  // la de `punto.codigo` o, si no viene (clic en un marcador con el panel abierto), la
  // principal del punto que elige la API. Todas las consultas del panel la llevan.
  const codigoObra = punto.codigo ?? null;

  const panelRef = useFocoAlMontar();
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('mediciones');
  const [modalAbierto, setModalAbierto] = useState(null); // 'altura' o 'nivel' o null
  const [modalDescargaAbierto, setModalDescargaAbierto] = useState(false);
  const [datosNivelFreatico, setDatosNivelFreatico] = useState(null);
  const [datosAlturaLimnimetrica, setDatosAlturaLimnimetrica] = useState(null);
  const [loadingNivelFreatico, setLoadingNivelFreatico] = useState(false);
  const [loadingAlturaLimnimetrica, setLoadingAlturaLimnimetrica] = useState(false);

  // Punto info detallado (sector_sha, canal, junta, subsubcuenca)
  const [puntoInfo, setPuntoInfo] = useState(null);
  // La obra que se está mostrando, según la API (siempre la misma de las cifras y los gráficos).
  const codigoMostrado = puntoInfo?.codigo ?? codigoObra;
  const codigosDelPunto = puntoInfo?.codigos_obra ?? [];
  // Los datos de detalle de la obra van plegados detrás de «Ver más»; al elegir otra obra vuelven a plegarse.
  const [verMasDetalles, setVerMasDetalles] = useState(false);
  // Cada carga anota para qué obra terminó (con éxito o con error). El panel solo se muestra cuando
  // todas terminaron para la obra actual: así no aparecen partes sueltas ni datos de la obra anterior.
  const clavePunto = `${punto.utm_norte}|${punto.utm_este}|${codigoObra ?? ''}`;
  const [infoResuelta, setInfoResuelta] = useState(null);
  const [nivelResuelto, setNivelResuelto] = useState(null);
  const [alturaResuelta, setAlturaResuelta] = useState(null);
  const [totalizadorResuelto, setTotalizadorResuelto] = useState(null);
  const [datosTotalizador, setDatosTotalizador] = useState(null);
  useEffect(() => { setVerMasDetalles(false); }, [punto.utm_norte, punto.utm_este, codigoObra]);

  useEffect(() => {
    const id = setTimeout(() => setIsOpen(true), 100);
    return () => clearTimeout(id);
  }, [])

  // Los gráficos se dibujan al abrir el panel (antes había que pedirlos con un botón).
  // Espera a que termine el análisis del punto; el estado IDLE vuelve cada vez que se
  // elige otro punto, así que esto corre una vez por punto.
  useEffect(() => {
    if (graphicsPuntosLoading === 0 && !analisisPuntoSeleccionadoLoading && punto.utm_norte && punto.utm_este) {
      loadPuntosGraphics(punto.utm_norte, punto.utm_este, codigoObra);
    }
  }, [graphicsPuntosLoading, analisisPuntoSeleccionadoLoading, punto.utm_norte, punto.utm_este, codigoObra]);

  // Cargar datos de nivel freático si existe
  useEffect(() => {
    if (nivelFreatico && punto.utm_norte && punto.utm_este && apiService && graphicsPuntosLoading === 2) {
      const clave = clavePunto;
      setLoadingNivelFreatico(true);
      apiService.getPuntosSeriesTiempoNivelFreatico(punto.utm_norte, punto.utm_este, codigoObra)
        .then(data => {
          // Ordenar los datos por fecha ascendente
          if (data?.nivel_por_tiempo) {
            // TEMP: drop pre-2014 readings until DB filters handle it.
            data.nivel_por_tiempo = filterByMinYear(data.nivel_por_tiempo)
              .sort((a, b) => parseFechaLocal(a.fecha_medicion) - parseFechaLocal(b.fecha_medicion));
          }
          setDatosNivelFreatico(data);
        })
        .catch(error => {
          console.error('Error al cargar serie de tiempo de nivel freático:', error);
          setDatosNivelFreatico(null);
        })
        .finally(() => {
          setLoadingNivelFreatico(false);
          setNivelResuelto(clave);
        });
    }
  }, [nivelFreatico, punto.utm_norte, punto.utm_este, codigoObra, apiService, graphicsPuntosLoading]);

  // Cargar datos de altura limnimétrica si existe
  useEffect(() => {
    if (alturaLimnimetrica && punto.utm_norte && punto.utm_este && apiService && graphicsPuntosLoading === 2) {
      const clave = clavePunto;
      setLoadingAlturaLimnimetrica(true);
      apiService.getPuntosSeriesTiempoAlturaLimnimetrica(punto.utm_norte, punto.utm_este, codigoObra)
        .then(data => {
          // Ordenar los datos por fecha ascendente
          if (data?.altura_por_tiempo) {
            // TEMP: drop pre-2014 readings until DB filters handle it.
            data.altura_por_tiempo = filterByMinYear(data.altura_por_tiempo)
              .sort((a, b) => parseFechaLocal(a.fecha_medicion) - parseFechaLocal(b.fecha_medicion));
          }
          setDatosAlturaLimnimetrica(data);
        })
        .catch(error => {
          console.error('Error al cargar serie de tiempo de altura limnimétrica:', error);
          setDatosAlturaLimnimetrica(null);
        })
        .finally(() => {
          setLoadingAlturaLimnimetrica(false);
          setAlturaResuelta(clave);
        });
    }
  }, [alturaLimnimetrica, punto.utm_norte, punto.utm_este, codigoObra, apiService, graphicsPuntosLoading]);

  // Totalizador (lectura acumulada del flujómetro, m³): la serie se pide con los gráficos y solo se
  // dibuja si la obra tiene lecturas. Un error o un 404 no deja el panel esperando.
  useEffect(() => {
    if (punto.utm_norte && punto.utm_este && apiService && graphicsPuntosLoading === 2) {
      const clave = clavePunto;
      let vigente = true;
      apiService.getPuntosSeriesTiempoTotalizador(punto.utm_norte, punto.utm_este, codigoObra)
        .then(data => {
          if (!vigente) return;
          if (data?.totalizador_por_tiempo) {
            data.totalizador_por_tiempo = data.totalizador_por_tiempo
              .filter(d => d.fecha_medicion && d.totalizador != null)
              .sort((a, b) => parseFechaLocal(a.fecha_medicion) - parseFechaLocal(b.fecha_medicion));
          }
          setDatosTotalizador(data);
        })
        .catch(error => {
          console.error('Error al cargar serie de totalizador:', error);
          if (vigente) setDatosTotalizador(null);
        })
        .finally(() => { if (vigente) setTotalizadorResuelto(clave); });
      return () => { vigente = false; };
    }
  }, [punto.utm_norte, punto.utm_este, codigoObra, apiService, graphicsPuntosLoading]);

  // Cargar info detallada del punto desde /puntos/info
  useEffect(() => {
    // Al cambiar de obra con el panel abierto no se deben ver datos de la anterior.
    setPuntoInfo(null);
    setDatosNivelFreatico(null);
    setDatosAlturaLimnimetrica(null);
    setDatosTotalizador(null);
    if (punto.utm_norte && punto.utm_este && apiService) {
      let vigente = true;
      const clave = clavePunto;
      apiService.getPuntoInfo(punto.utm_norte, punto.utm_este, codigoObra)
        .then(data => { if (vigente) setPuntoInfo(data); })
        .catch(() => { if (vigente) setPuntoInfo(null); })
        .finally(() => { if (vigente) setInfoResuelta(clave); });
      return () => { vigente = false; };
    }
  }, [punto.utm_norte, punto.utm_este, codigoObra, apiService]);

  // ¿Falta algo por cargar? Un error cuenta como terminado (el panel muestra su aviso con «Reintentar»).
  const hayPunto = Boolean(punto.utm_norte && punto.utm_este);
  const infoLista = !hayPunto || !apiService || infoResuelta === clavePunto;
  const graficosListos = !hayPunto || graphicsPuntosLoading === 2 || graphicsPuntosLoading === 3;
  const seriesListas =
    graphicsPuntosLoading === 3 ||
    ((!nivelFreatico || nivelResuelto === clavePunto) && (!alturaLimnimetrica || alturaResuelta === clavePunto) &&
      (!hayPunto || totalizadorResuelto === clavePunto));
  const cargandoPanel = Boolean(analisisPuntoSeleccionadoLoading) || !infoLista || !graficosListos || !seriesListas;

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      role="region"
      aria-label="Detalle de la obra"
      data-sidebar="right"
      className={`
        fixed inset-0 z-[1000] bg-white text-sm overflow-y-auto outline-none
        p-4 space-y-6
        md:absolute md:inset-auto md:right-0 md:top-0 md:h-full md:shadow-md
        md:p-6 lg:p-8
        w-screen md:w-[24rem] lg:w-[32rem] xl:w-[45rem]

        transform transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none
        ${isOpen ? "translate-x-0" : "translate-x-full"}
      `}
    >
      <ButtonOpenCloseSidebar toggleSidebar={setRightSidebarAbiertoPunto} setIsOpen={setIsOpen} />

      {/* pr-12 en móvil: ahí el botón de cerrar es absolute en top-3 right-3 y se
          superpondría con la descarga. En md+ ese botón se va a la izquierda. */}
      <div className="flex items-center justify-between gap-2 border-b pb-2 mt-2 pr-12 md:pr-0">
        <h2 className="text-2xl font-bold">Análisis del punto</h2>

        {codigoMostrado && (
          <button
            type="button"
            onClick={() => setModalDescargaAbierto(true)}
            aria-label="Descargar datos"
            title="Descargar datos de la obra"
            className="
              shrink-0
              w-9 h-9
              rounded
              bg-cyan-700 hover:bg-cyan-800 active:bg-cyan-900
              text-white
              flex items-center justify-center
              focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500
              transition
              cursor-pointer
            "
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 3v12" />
              <path d="M7 12l5 5 5-5" />
              <path d="M5 21h14" />
            </svg>
          </button>
        )}
      </div>

      {cargandoPanel ? (
        <div className="flex justify-center py-24">
          <Cargando texto="Cargando los datos de la obra..." />
        </div>
      ) : (
      <>
      {/* Tab navigation */}
      <div className="flex border-b border-gray-200 mb-4">
        <button
          onClick={() => setActiveTab('mediciones')}
          className={`flex-1 py-2 text-sm font-medium transition-colors ${
            activeTab === 'mediciones'
              ? 'text-cyan-700 border-b-2 border-cyan-700'
              : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          📈 Mediciones
        </button>
        <button
          onClick={() => setActiveTab('derechos')}
          className={`flex-1 py-2 text-sm font-medium transition-colors ${
            activeTab === 'derechos'
              ? 'text-green-700 border-b-2 border-green-700'
              : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          ⚖️ Derechos
        </button>
      </div>

      {activeTab === 'mediciones' && (
        <>
      <h3 className="text-lg font-semibold">
        Coordenadas: <span className="text-cyan-800 font-bold">
          {punto.lat?.toFixed(5)} / {punto.lon?.toFixed(5)}
        </span>
      </h3>
      {utmPunto && (
        <p className="text-sm text-gray-600 mt-1">
          <strong>UTM (WGS84):</strong> {utmPunto}
        </p>
      )}
      {codigoMostrado && codigosDelPunto.length > 1 ? (
        <div className="mt-1">
          <label htmlFor="selector-obra-punto" className="text-base text-gray-700">
            <strong>Código de obra:</strong>
          </label>{' '}
          <select
            id="selector-obra-punto"
            value={codigoMostrado}
            onChange={(e) => loadPuntoAnalysis?.({
              // Solo la ubicación y la obra elegida: los atributos que el popup agregó al punto
              // son de la obra anterior y el panel los vuelve a pedir para la nueva.
              utm_norte: punto.utm_norte,
              utm_este: punto.utm_este,
              lat: punto.lat,
              lon: punto.lon,
              zone_used: punto.zone_used,
              huso: punto.huso,
              coordenada_valida: punto.coordenada_valida,
              codigo: e.target.value
            })}
            aria-describedby="nota-obras-punto"
            className="min-h-9 pointer-coarse:min-h-11 rounded border border-gray-300 bg-white px-2 text-base text-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            {codigosDelPunto.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <p id="nota-obras-punto" className="text-xs text-gray-600 mt-1">
            En esta coordenada hay {codigosDelPunto.length} obras de captación. Las cifras, los gráficos,
            los derechos y la descarga son de la obra elegida.
          </p>
        </div>
      ) : codigoMostrado && (
        <p className="text-base text-gray-700 mt-1">
          <strong>Código de obra:</strong> {codigoMostrado}
        </p>
      )}

      {(puntoInfo?.sector_sha || punto.sector_sha) && (
        <p className="text-sm text-gray-600 mt-1">
          <strong>SHAC:</strong> {puntoInfo?.sector_sha || punto.sector_sha}
        </p>
      )}

      {(puntoInfo?.apr ?? punto.apr) !== null && (puntoInfo?.apr ?? punto.apr) !== undefined && (
        <p className="text-sm text-gray-600 mt-1">
          <strong>Servicio Sanitario Rural:</strong> {(puntoInfo?.apr ?? punto.apr) ? 'Sí' : 'No'}
        </p>
      )}

      {(puntoInfo?.id_junta || punto.id_junta) && (
        <p className="text-sm text-gray-600 mt-1">
          <strong>Junta de Vigilancia:</strong>{' '}
          {etiquetaJunta(puntoInfo?.id_junta || punto.id_junta, puntoInfo?.nombre_junta)}
        </p>
      )}

      {(puntoInfo?.canales_transmision?.length > 0 || puntoInfo?.canal_transmision != null) && (
        <p className="text-sm text-gray-600 mt-1">
          <strong>{TIPO_TRANSMISION_LABEL}:</strong>{' '}
          {getTiposTransmision(puntoInfo.canales_transmision, puntoInfo.canal_transmision)}
        </p>
      )}

      {puntoInfo?.nombre_subsubcuenca && (
        <p className="text-sm text-gray-600 mt-1">
          <strong>Subsubcuenca:</strong> {puntoInfo.nombre_subsubcuenca}
        </p>
      )}

      {puntoInfo && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setVerMasDetalles(v => !v)}
            aria-expanded={verMasDetalles}
            aria-controls="detalles-obra"
            className="inline-flex items-center gap-1 min-h-9 pointer-coarse:min-h-11 text-sm font-medium text-cyan-800 hover:text-cyan-900 hover:underline underline-offset-2 cursor-pointer"
          >
            {verMasDetalles ? 'Ver menos' : 'Ver más'}
            <svg
              width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
              className={`transition-transform motion-reduce:transition-none ${verMasDetalles ? 'rotate-180' : ''}`}
            >
              <path d="M5 8l5 5 5-5" />
            </svg>
          </button>
          <div id="detalles-obra">
          {verMasDetalles && (
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-gray-600">
              {[
                ['Nombre de la obra', puntoInfo.nombre_obra],
                ['Otras obras en esta coordenada', codigosDelPunto.length > 1 ? codigosDelPunto.filter((c) => c !== codigoMostrado).join(', ') : null],
                ['Región', puntoInfo.cod_region != null ? getNombreRegion(puntoInfo.cod_region) : null],
                // Provincia y comuna llegan como códigos de la DGA (jerárquicos: se leen junto con la
                // región). Los nombres salen de un catálogo estático del MOP; a futuro, de la API de la DGA.
                ['Provincia', getNombreProvincia(puntoInfo.cod_region, puntoInfo.cod_provincia)],
                ['Comuna', getNombreComuna(puntoInfo.cod_region, puntoInfo.cod_provincia, puntoInfo.cod_comuna)],
                ['Acuífero', puntoInfo.nom_acuifero],
                ['Fuente superficial', puntoInfo.nom_fuente_superficial],
                ['Nombre de la fuente', puntoInfo.nombre_fuente],
                ['Naturaleza', NATURALEZA[puntoInfo.naturaleza] ?? null],
                // Los tipos del catálogo (pozo, noria, dren…) son de captaciones subterráneas; en los datos
                // TIPO_OBRA vale 1 en todas las obras, también en las superficiales, así que solo se muestra
                // en las subterráneas.
                ['Tipo de obra', puntoInfo.naturaleza === 1 ? (TIPO_OBRA[puntoInfo.tipo_obra] ?? null) : null],
                ['Canal', puntoInfo.nombre_canal],
                ['Habilitada', puntoInfo.habilitada == null ? null : (puntoInfo.habilitada ? 'Sí' : 'No')],
                ['Estado de la obra', ESTADO_OBRA[puntoInfo.estado_obra] ?? null],
                ['Titular principal', puntoInfo.titular_principal
                  ? `${puntoInfo.titular_principal}${puntoInfo.rut_titular_principal ? ` (${puntoInfo.rut_titular_principal})` : ''}`
                  : null],
                ['Titulares', puntoInfo.n_titulares > 1 ? puntoInfo.n_titulares : null],
                ['Ejercicio del derecho', puntoInfo.ejercicios_derecho?.length > 0 ? puntoInfo.ejercicios_derecho.join('; ') : null],
                ['Mediciones totales', puntoInfo.n_mediciones != null ? fmtNumero(puntoInfo.n_mediciones) : null],
                ['Primera medición', fmtFecha(puntoInfo.primera_medicion)],
                ['Última medición', fmtFecha(puntoInfo.ultima_medicion)],
              ]
                .filter(([, v]) => v !== null && v !== undefined && v !== '')
                .map(([etiqueta, valor]) => (
                  <div key={etiqueta} className="contents">
                    <dt className="font-semibold">{etiqueta}:</dt>
                    <dd>{valor}</dd>
                  </div>
                ))}
            </dl>
          )}
          </div>
        </div>
      )}

      {/* Periodo de análisis */}
      {!analisisPuntoSeleccionadoLoading && caudal.primera_fecha && caudal.ultima_fecha && (
        <p className="text-sm text-gray-600">
          <strong>Periodo de análisis:</strong>{' '}
          {parseFechaLocal(caudal.primera_fecha).toLocaleDateString('es-CL', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
          }).replace('.', '')}{' - '}
          {parseFechaLocal(caudal.ultima_fecha).toLocaleDateString('es-CL', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
          }).replace('.', '')}
        </p>
      )}

      {alturaLimnimetrica && alturaLimnimetrica.promedio !== null && alturaLimnimetrica.promedio !== undefined && (
        <div className="mt-3">
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-3 rounded-lg bg-orange-50/80 px-3 py-2 border border-orange-100 shadow-sm flex-1">
              {/* ícono gota */}
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-orange-100">
                <svg width="18" height="18" viewBox="0 0 28 36" aria-hidden="true">
                  <path d="M14 2 C14 2 4 15 4 21 a10 10 0 0 0 20 0 C24 15 14 2 14 2z"
                    fill="#FF5722" stroke="white" strokeWidth="1.5" />
                </svg>
              </span>

              {/* texto */}
              <div className="leading-tight">
                <div className="text-xs uppercase tracking-wide text-orange-700 font-semibold">
                  Altura limnimétrica promedio
                </div>
                <div className="text-xl font-extrabold text-orange-900 tabular-nums">
                  {new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(alturaLimnimetrica.promedio)}
                  <span className="ml-1 text-sm font-semibold text-orange-700">m</span>
                </div>
              </div>
            </div>

            {/* Botón Ver más */}
            <button
              onClick={() => setModalAbierto('altura')}
              className="group bg-orange-600 hover:bg-orange-700 active:bg-orange-800 text-white text-xs font-semibold px-4 py-2.5 rounded-lg transition-[background-color,box-shadow,transform] duration-200 whitespace-nowrap shadow-md hover:shadow-lg motion-safe:hover:scale-105 motion-safe:active:scale-95 cursor-pointer flex items-center gap-1.5"
              title="Ver detalles completos"
            >
              Ver más
              <svg className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {nivelFreatico && nivelFreatico.promedio !== null && nivelFreatico.promedio !== undefined && (
        <div className="mt-3">
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-3 rounded-lg bg-cyan-50/80 px-3 py-2 border border-cyan-100 shadow-sm flex-1">
              {/* ícono gota */}
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-cyan-100">
                <svg width="18" height="18" viewBox="0 0 28 36" aria-hidden="true">
                  <path d="M14 2 C14 2 4 15 4 21 a10 10 0 0 0 20 0 C24 15 14 2 14 2z"
                    fill="#0891b2" stroke="white" strokeWidth="1.5" />
                </svg>
              </span>

              {/* texto */}
              <div className="leading-tight">
                <div className="text-xs uppercase tracking-wide text-cyan-700 font-semibold">
                  Nivel Freático promedio
                </div>
                <div className="text-xl font-extrabold text-cyan-900 tabular-nums">
                  {new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(nivelFreatico.promedio)}
                  <span className="ml-1 text-sm font-semibold text-cyan-700">m</span>
                </div>
              </div>
            </div>

            {/* Botón Ver más */}
            <button
              onClick={() => setModalAbierto('nivel')}
              className="group bg-cyan-600 hover:bg-cyan-700 active:bg-cyan-800 text-white text-xs font-semibold px-4 py-2.5 rounded-lg transition-[background-color,box-shadow,transform] duration-200 whitespace-nowrap shadow-md hover:shadow-lg motion-safe:hover:scale-105 motion-safe:active:scale-95 cursor-pointer flex items-center gap-1.5"
              title="Ver detalles completos"
            >
              Ver más
              <svg className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {!analisisPuntoSeleccionadoLoading ? (
        <div className="space-y-4 pt-2">
          <h3 className="text-base font-semibold text-gray-700">Análisis Estadístico de Caudal</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-4">

            <EstadisticBox boxcolor="blue" label="Total de registros con caudal" value={caudal.total_registros} />
            <EstadisticBox boxcolor="green" label="Caudal promedio (L/s)" value={caudal.promedio} />
            <EstadisticBox boxcolor="yellow" label="Caudal mínimo (L/s)" value={caudal.minimo} />
            <EstadisticBox boxcolor="red" label="Caudal máximo (L/s)" value={caudal.maximo} />
            {/* /puntos/estadisticas devuelve `desviacion_estandar`, no `caudal_desviacion_estandar` */}
            <EstadisticBox boxcolor="purple" label="Desviación estándar del caudal (L/s)" value={caudal.desviacion_estandar} />
          </div>
        </div>
      ) : (
        <div className="space-y-2 mt-16 mx-auto flex justify-center">
          <Cargando />
        </div>
      )}

      {graphicsPuntosLoading === 3 && (
        <div role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <p>No se pudieron cargar los gráficos.</p>
          <button
            type="button"
            onClick={() => loadPuntosGraphics(punto.utm_norte, punto.utm_este, codigoObra)}
            className="mt-2 min-h-9 pointer-coarse:min-h-11 rounded bg-red-700 px-3 font-semibold text-white hover:bg-red-800 cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      )}

      {graphicsPuntosLoading === 1 && (
        <PuntoGraphicsLoadingSkeleton
          hasNivelFreatico={nivelFreatico && nivelFreatico.promedio !== null && nivelFreatico.promedio !== undefined}
          hasAlturaLimnimetrica={alturaLimnimetrica && alturaLimnimetrica.promedio !== null && alturaLimnimetrica.promedio !== undefined}
        />
      )}

      {graphicsPuntosLoading === 2 && (
        <div className="space-y-28 mt-6 border-t pt-6">
          <h3 className="text-lg font-semibold">Gráficos</h3>

          {/* Gráfico de Caudal */}
          <div className="w-full">
            <SingleTimeSeriesChart
              data={graficosPuntosData.caudal_por_tiempo || []}
              titulo="Caudal por tiempo"
              unidad="L/s"
              dataKey="caudal"
              color={COLOR.caudal}
            />
          </div>

          {/* Gráfico de Nivel Freático */}
          {nivelFreatico && (
            <div className="w-full">
              {loadingNivelFreatico ? (
                <div className="flex items-center justify-center h-full">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cyan-600"></div>
                </div>
              ) : datosNivelFreatico?.nivel_por_tiempo && datosNivelFreatico.nivel_por_tiempo.length > 0 ? (
                <SingleTimeSeriesChart
                  data={datosNivelFreatico.nivel_por_tiempo}
                  titulo="Nivel Freático por tiempo"
                  unidad="m"
                  dataKey="nivel_freatico"
                  color={COLOR.nivelFreatico}
                  allowYAxisInvert={true}
                />
              ) : (
                <p className="text-sm text-gray-500">No hay datos disponibles</p>
              )}
            </div>
          )}

          {/* Gráfico de Altura Limnimétrica */}
          {alturaLimnimetrica && (
            <div className="w-full">
              {loadingAlturaLimnimetrica ? (
                <div className="flex items-center justify-center h-full">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-600"></div>
                </div>
              ) : datosAlturaLimnimetrica?.altura_por_tiempo && datosAlturaLimnimetrica.altura_por_tiempo.length > 0 ? (
                <SingleTimeSeriesChart
                  data={datosAlturaLimnimetrica.altura_por_tiempo}
                  titulo="Altura Limnimétrica por tiempo"
                  unidad="m"
                  dataKey="altura_linimetrica"
                  color={COLOR.alturaLimnimetrica}
                />
              ) : (
                <p className="text-sm text-gray-500">No hay datos disponibles</p>
              )}
            </div>
          )}

          {/* Gráfico de Totalizador: solo si la obra tiene lecturas */}
          {datosTotalizador?.totalizador_por_tiempo?.length > 0 && (
            <div className="w-full">
              <SingleTimeSeriesChart
                data={datosTotalizador.totalizador_por_tiempo}
                titulo="Totalizador (lectura acumulada)"
                unidad="m³"
                dataKey="totalizador"
                color={COLOR.caudal}
              />
            </div>
          )}
        </div>
      )}

      {/* Predicción del nivel freático: al final del detalle, cuando ya están las series */}
      {graphicsPuntosLoading === 2 && (
        <PrediccionNivelFreatico
          key={clavePunto}
          serieNivel={datosNivelFreatico?.nivel_por_tiempo}
          serieCaudal={graficosPuntosData?.caudal_por_tiempo}
          punto={punto}
          codigoObra={codigoObra}
          apiService={apiService}
        />
      )}

        </>
      )}

      {activeTab === 'derechos' && (
        <DerechosTab
          punto={punto}
          codigoObra={codigoObra}
          apiService={apiService}
          caudalData={graficosPuntosData?.caudal_por_tiempo || []}
          graficosListos={graphicsPuntosLoading === 2}
          graphicsPuntosLoading={graphicsPuntosLoading}
          loadPuntosGraphics={loadPuntosGraphics}
        />
      )}

      </>
      )}

      {/* Modales */}
      <ModalDetalles
        isOpen={modalAbierto === 'altura'}
        onClose={() => setModalAbierto(null)}
        titulo="Detalles Altura Limnimétrica"
        datos={alturaLimnimetrica || {}}
      />

      <ModalDetalles
        isOpen={modalAbierto === 'nivel'}
        onClose={() => setModalAbierto(null)}
        titulo="Detalles Nivel Freático"
        datos={nivelFreatico || {}}
      />

      <ModalDescargaDatos
        isOpen={modalDescargaAbierto}
        onClose={() => setModalDescargaAbierto(false)}
        codigoObra={codigoMostrado}
        apiService={apiService}
      />
    </div>
  );
}
