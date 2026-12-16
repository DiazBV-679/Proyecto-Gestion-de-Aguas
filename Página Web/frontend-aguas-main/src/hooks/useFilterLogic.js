import { useState, useEffect, useMemo, useCallback } from 'react';
import { FILTER_CONFIG } from '../constants/apiEndpoints.js';
import { buildQueryParams, getFilteredOptions } from '../utils/filterUtils.js';
import { convertPuntoUTMtoLatLon } from '../utils/utmConverter.js';
import { etiquetaJunta } from '../utils/junta';
import { registrarEvento } from '../utils/analitica.js';

/**
 * Traduce un fallo de la consulta de puntos a un mensaje que dice qué pasó y qué
 * hacer. `reintentable` = repetir la misma consulta puede funcionar.
 */
const describirErrorConsulta = (err) => {
  if (err?.response?.status === 400) {
    const detalle = err.response?.data?.detail;
    return {
      tipo: 'filtros',
      reintentable: false,
      mensaje: `Los filtros elegidos no son válidos${typeof detalle === 'string' ? ` (${detalle})` : ''}. ` +
        'Cambia la selección y vuelve a consultar.',
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      tipo: 'red',
      reintentable: true,
      mensaje: 'Sin conexión a internet. Revisa tu red y vuelve a intentarlo. El mapa mantiene el resultado anterior.',
    };
  }
  if (err?.name === 'TimeoutError' || err?.response?.status >= 500 || err instanceof TypeError) {
    return {
      tipo: 'servicio',
      reintentable: true,
      mensaje: 'No se pudo consultar las obras. La base de datos puede estar iniciándose; ' +
        'intenta de nuevo en un momento. El mapa mantiene el resultado anterior.',
    };
  }
  return {
    tipo: 'inesperado',
    reintentable: true,
    mensaje: 'No se pudo consultar las obras por un error inesperado. El mapa mantiene el resultado anterior.',
  };
};

export const useFilterLogic = (datosOriginales, isLoaded, apiService) => {
  const [filtros, setFiltros] = useState(FILTER_CONFIG.DEFAULT_FILTERS);
  const [puntos, setPuntos] = useState([]);
  const [queryCompleted, setQueryCompleted] = useState(false);
  const [errorConsulta, setErrorConsulta] = useState(null);
  const [shacsDisponibles, setShacsDisponibles] = useState([]);
  const [juntasDisponibles, setJuntasDisponibles] = useState([]);

  // Opciones filtradas para los selects
  const filteredOptions = useMemo(() =>
    getFilteredOptions(datosOriginales, filtros),
    [datosOriginales, filtros]
  );

  // Códigos geográficos que usan SHACs y Juntas. Los efectos dependen de estos
  // valores y no de `datosOriginales`: antes, al llegar las cuencas ambos
  // efectos se repetían con los mismos parámetros y la base resolvía cada
  // consulta dos veces en el arranque (la primera respuesta se descartaba).
  const { regionGeo, codCuencaGeo, codSubcuencaGeo } = useMemo(() => {
    const cuencaData = filtros.cuenca
      ? datosOriginales.find(d => d.nom_cuenca === filtros.cuenca)
      : null;
    const subcuencaData = filtros.subcuenca && filtros.subcuenca !== 'No registrada' && cuencaData
      ? datosOriginales.find(d => d.nom_cuenca === filtros.cuenca && d.nom_subcuenca === filtros.subcuenca)
      : null;
    return {
      regionGeo: filtros.region ? parseInt(filtros.region) : undefined,
      codCuencaGeo: cuencaData?.cod_cuenca,
      codSubcuencaGeo: subcuencaData?.cod_subcuenca,
    };
  }, [filtros.region, filtros.cuenca, filtros.subcuenca, datosOriginales]);

  // Re-fetch SHACs when geographic filters change
  useEffect(() => {
    if (!apiService) return;

    setShacsDisponibles([]);
    let cancelled = false;

    apiService.getShacs({ region: regionGeo, cod_cuenca: codCuencaGeo, cod_subcuenca: codSubcuencaGeo })
      .then(data => {
        if (cancelled) return;
        const opciones = (data?.shacs || [])
          .filter(s => s.sector_sha)
          .map(s => ({ value: s.cod_sector_sha, label: s.sector_sha }));
        setShacsDisponibles(opciones);
      })
      .catch(err => {
        if (cancelled) return;
        console.error('Error cargando SHACs:', err);
        setShacsDisponibles([]);
      });

    return () => { cancelled = true; };
  }, [regionGeo, codCuencaGeo, codSubcuencaGeo, apiService]);

  // Re-fetch Juntas when geographic filters change
  useEffect(() => {
    if (!apiService) return;

    setJuntasDisponibles([]);
    let cancelled = false;

    apiService.getJuntas({ region: regionGeo, cod_cuenca: codCuencaGeo, cod_subcuenca: codSubcuencaGeo })
      .then(data => {
        if (cancelled) return;
        const opciones = (data?.juntas || []).map(j => ({
          value: j.id_junta,
          label: etiquetaJunta(j.id_junta, j.nombre_junta)
        }));
        setJuntasDisponibles(opciones);
      })
      .catch(err => {
        if (cancelled) return;
        console.error('Error cargando Juntas:', err);
        setJuntasDisponibles([]);
      });

    return () => { cancelled = true; };
  }, [regionGeo, codCuencaGeo, codSubcuencaGeo, apiService]);

  // Reset query state when filters change so UI shows pending indicator
  useEffect(() => {
    setQueryCompleted(false);
  }, [filtros.region, filtros.cuenca, filtros.subcuenca, filtros.subsubcuenca, filtros.tipoPunto,
      filtros.provincia, filtros.comuna, filtros.pozo, filtros.shac, filtros.apr, filtros.id_junta,
      filtros.fechaInicio, filtros.fechaFin, filtros.fechaPredefinida,
      filtros.codigo_obra, filtros.canal_transmision, filtros.habilitada,
      filtros.con_derecho, filtros.parte_junta, filtros.representa_junta, filtros.caudal_minimo,
      filtros.caudal_maximo, filtros.ultima_medicion]);

  // Función para manejar cambios en filtros
  const handleFiltroChange = (e) => {
    const { name, value } = e.target;
    registrarEvento('filtro', { filtro: name, valor: name === 'codigo_obra' ? '' : String(value) });

    if (name === 'region') {
      setFiltros(prev => ({ ...prev, region: value, provincia: '', comuna: '', cuenca: '', subcuenca: '', subsubcuenca: '', shac: '', id_junta: '' }));
    } else if (name === 'provincia') {
      setFiltros(prev => ({ ...prev, provincia: value, comuna: '' }));
    } else if (name === 'cuenca') {
      setFiltros(prev => ({ ...prev, cuenca: value, subcuenca: '', subsubcuenca: '', shac: '', id_junta: '' }));
    } else if (name === 'subcuenca') {
      setFiltros(prev => ({ ...prev, subcuenca: value, subsubcuenca: '', shac: '', id_junta: '' }));
    } else if (name === 'tipoPunto') {
      setFiltros(prev => ({ ...prev, tipoPunto: value }));
    } else if (name === 'fechaInicio' || name === 'fechaFin') {
      setFiltros(prev => ({ ...prev, [name]: value }));
    } else {
      setFiltros(prev => ({ ...prev, [name]: value }));
    }
  };

  // Función para obtener coordenadas únicas
  const handleCoordenadasUnicas = useCallback(async () => {
    try {
      setQueryCompleted(false); // Reset del estado de consulta

      const queryParams = buildQueryParams(filtros, datosOriginales);
      const data = await apiService.getPuntos(queryParams);

      if (Array.isArray(data)) {
        // Convertir coordenadas UTM a lat/lon. Si se buscó por código (coincidencia exacta), el
        // punto lleva esa obra: su coordenada puede tener otras y el popup y el panel deben abrir
        // la buscada, no la principal del punto (observación 2.3).
        const codigoBuscado = filtros.codigo_obra ? String(filtros.codigo_obra).trim() : '';
        setPuntos(data.map(punto => {
          const convertido = convertPuntoUTMtoLatLon(punto);
          return codigoBuscado ? { ...convertido, codigo: codigoBuscado } : convertido;
        }));
      } else {
        console.error("Respuesta inesperada:", data);
        setPuntos([]);
      }
      setErrorConsulta(null);
      setQueryCompleted(true);
    } catch (err) {
      console.error("Error al obtener coordenadas:", err);

      // El aviso (AvisoConsulta) nombra el problema y ofrece reintentar; antes
      // era un alert() del navegador que bloqueaba la página.
      setErrorConsulta(describirErrorConsulta(err));

      // No se vacía el mapa: un fallo pasajero no debe borrar lo que ya se veía.
      setQueryCompleted(true); // ✅ Marcar como completado incluso en caso de error
    }
  }, [filtros, datosOriginales, apiService]);

  return {
    // Estados
    filtros,
    setFiltros,
    puntos,
    setPuntos,
    queryCompleted, // ✅ Nuevo estado para saber si la consulta terminó
    errorConsulta,
    descartarErrorConsulta: () => setErrorConsulta(null),

    // Datos calculados
    filteredOptions,
    shacsDisponibles,
    juntasDisponibles,

    // Funciones
    handleFiltroChange,
    handleCoordenadasUnicas
  };
};