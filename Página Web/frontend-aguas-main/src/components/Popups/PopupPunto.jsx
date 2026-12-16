import { useState, useEffect, useRef } from "react";
import { getPuntoTypeLabel, getMarkerColor } from "../../utils/mapUtils";
import { sanitizeText } from "../../utils/sanitize";
import { getTiposTransmision, TIPO_TRANSMISION_LABEL } from "../../constants/tipoTransmision";
import { etiquetaJunta } from "../../utils/junta";

// Caché global para evitar peticiones duplicadas
const puntoInfoCache = new Map();

export const PopupPunto = ({ punto, handleShowSidebarCuencas, handleShowSidebarSubcuencas, handleShowSidebarShac, handleShowSidebarPunto, apiService }) => {
  const [puntoInfo, setPuntoInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const hasFetchedRef = useRef(false);

  useEffect(() => {
    // Evitar fetch si ya se hizo para este componente
    if (hasFetchedRef.current) return;

    // La obra cuenta en la clave: una coordenada puede tener varias (observación 2.3).
    const cacheKey = `${punto.utm_norte}-${punto.utm_este}-${punto.codigo ?? ''}`;

    // Verificar si ya está en caché
    if (puntoInfoCache.has(cacheKey)) {
      setPuntoInfo(puntoInfoCache.get(cacheKey));
      setLoading(false);
      hasFetchedRef.current = true;
      return;
    }

    const fetchPuntoInfo = async () => {
      try {
        setLoading(true);
        const info = await apiService.getPuntoInfo(punto.utm_norte, punto.utm_este, punto.codigo ?? null);

        // Guardar en caché
        puntoInfoCache.set(cacheKey, info);

        setPuntoInfo(info);
        hasFetchedRef.current = true;
      } catch (error) {
        console.error("Error al cargar información del punto:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchPuntoInfo();
  }, [punto.utm_norte, punto.utm_este, punto.codigo, apiService]);

  if (loading) {
    return (
      <div className="text-sm flex flex-col justify-center items-center" style={{ minWidth: '280px', minHeight: '200px', padding: '1rem' }}>
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cyan-800"></div>
        <p className="mt-2 text-gray-600">Cargando...</p>
      </div>
    );
  }

  if (!puntoInfo) {
    return (
      <div className="text-sm text-red-600">
        Error al cargar la información del punto
      </div>
    );
  }

  const subcuencaNombre = sanitizeText(puntoInfo.nombre_subcuenca) || 'Sin registro';
  const subcuencaCodigo = puntoInfo.cod_subcuenca || 'sin_registro';

  const safeCuencaNombre = sanitizeText(puntoInfo.nombre_cuenca);
  const safeTipo = sanitizeText(getPuntoTypeLabel(puntoInfo));
  const safeCodigo = sanitizeText(puntoInfo.codigo) || 'Sin código';
  const esSuperficial = puntoInfo.es_pozo_subterraneo === false;
  const geoLabel = esSuperficial ? 'Subsubcuenca' : 'SHAC';
  const geoValue = esSuperficial
    ? (sanitizeText(puntoInfo.nombre_subsubcuenca) || '—')
    : (sanitizeText(puntoInfo.sector_sha) || '—');

  const accentColor = getMarkerColor(puntoInfo);
  // El color del marcador (naranja 3,2:1, azul 4,4:1 sobre blanco) no alcanza para texto ni
  // para un botón con texto blanco: se usa una variante más oscura del mismo tono.
  const accentFuerte = puntoInfo.es_pozo_subterraneo === true ? '#1d5fa8'
    : puntoInfo.es_pozo_subterraneo === false ? '#c2410c' : '#4b5563';

  // El SHAC ya tiene su propia fila enlazada más abajo. La fila genérica de
  // geografía solo debe aparecer cuando no la duplica: para un punto
  // superficial muestra la subsubcuenca, y para uno subterráneo solo si falta
  // el código de sector y por eso el enlace no se pudo dibujar.
  const showShacEnlace = Boolean(puntoInfo.sector_sha) && puntoInfo.cod_sector_sha != null;
  const showGeo = esSuperficial || !showShacEnlace;

  const showJunta = puntoInfo.parte_junta === true && puntoInfo.id_junta != null;
  const showCanal = (puntoInfo.canales_transmision?.length > 0)
    || (puntoInfo.canal_transmision != null && String(puntoInfo.canal_transmision).trim() !== '');
  const safeCanal = showCanal
    ? sanitizeText(getTiposTransmision(puntoInfo.canales_transmision, puntoInfo.canal_transmision))
    : null;

  return (
    <div
      className="text-sm bg-white rounded-md overflow-hidden px-3 py-2"
      style={{ minWidth: '280px' }}
    >
      <div className="mb-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-gray-900 leading-tight">
          <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: accentColor }} />
          {safeTipo}
        </p>
        <p className="text-xs font-mono font-bold text-gray-900">{safeCodigo}</p>
        {puntoInfo.codigos_obra?.length > 1 && (
          <p className="text-xs text-gray-600">
            {/* Observación 2.3: la coordenada tiene más obras; el panel permite elegirlas. */}
            Hay {puntoInfo.codigos_obra.length} obras en esta coordenada. Puede elegirlas en «Analizar Punto».
          </p>
        )}
      </div>

      <hr className="border-gray-200 mb-2" />

      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 items-baseline">
        <span className="text-xs font-semibold text-gray-500">Cuenca</span>
        <span
          onClick={() => handleShowSidebarCuencas(puntoInfo.nombre_cuenca, puntoInfo.cod_cuenca)}
          className="font-medium underline underline-offset-2 cursor-pointer hover:opacity-70 transition-opacity"
          style={{ color: accentFuerte }}
        >
          {safeCuencaNombre}
        </span>

        <span className="text-xs font-semibold text-gray-500">Subcuenca</span>
        <span
          onClick={() => handleShowSidebarSubcuencas(subcuencaNombre, subcuencaCodigo, puntoInfo.cod_cuenca, puntoInfo.nombre_cuenca)}
          className="font-medium underline underline-offset-2 cursor-pointer hover:opacity-70 transition-opacity"
          style={{ color: accentFuerte }}
        >
          {subcuencaNombre}
        </span>

        {showShacEnlace && (
          <>
            <span className="text-xs font-semibold text-gray-500">SHAC</span>
            <span
              onClick={() => handleShowSidebarShac(puntoInfo.sector_sha, puntoInfo.cod_sector_sha)}
              className="font-medium underline underline-offset-2 cursor-pointer hover:opacity-70 transition-opacity"
              style={{ color: accentFuerte }}
            >
              {puntoInfo.sector_sha}
            </span>
          </>
        )}

        {showGeo && (
          <>
            <span className="text-xs font-semibold text-gray-500">{geoLabel}</span>
            <span className="text-gray-900">{geoValue}</span>
          </>
        )}

        {showJunta && (
          <>
            <span className="text-xs font-semibold text-gray-500">Junta vigil.</span>
            <span className="text-gray-900">
              {sanitizeText(etiquetaJunta(puntoInfo.id_junta, puntoInfo.nombre_junta))}
            </span>
          </>
        )}

        {showCanal && (
          <>
            <span className="text-xs font-semibold text-gray-500">{TIPO_TRANSMISION_LABEL}</span>
            <span className="text-gray-900">{safeCanal}</span>
          </>
        )}

        {/* Sin "Caudal prom. histórico" ni "Nº mediciones históricas" (observación
            2.4, sept. 2026): repetían cifras del Análisis del punto, calculadas
            sobre otro periodo, y la DGA pidió sacarlas. */}
      </div>

      <button
        className="w-full mt-3 px-3 py-2 text-sm font-semibold text-white rounded cursor-pointer transition-opacity hover:opacity-90"
        style={{ backgroundColor: accentFuerte }}
        onClick={() => handleShowSidebarPunto({ ...punto, ...puntoInfo })}
      >
        Analizar Punto
      </button>
    </div>
  );
}
