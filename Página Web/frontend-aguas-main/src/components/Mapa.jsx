import React, { useState, useEffect, useRef } from 'react';
import 'leaflet/dist/leaflet.css';
import 'leaflet-draw/dist/leaflet.draw.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';

import { MapProvider, useMapContext } from '../contexts/MapContext.jsx';
import { MapContainer } from './map/MapContainer.jsx';
import { SidebarManager } from './map/SidebarManager.jsx';
import AvisoConsulta from './UI/AvisoConsulta.jsx';
import { iniciarAnalitica, registrarEvento } from '../utils/analitica.js';

const MapaContent = () => {
  const [isLeafletLoaded, setIsLeafletLoaded] = useState(false);

  // Analítica anónima: no-op si el build no trae PUBLIC_APPINSIGHTS_CONNECTION_STRING
  useEffect(() => { iniciarAnalitica(); }, []);

  // Cargar leaflet-draw solo después de que leaflet esté disponible
  useEffect(() => {
    const loadLeafletDraw = async () => {
      if (typeof window !== 'undefined') {
        // Asegurar que Leaflet esté cargado primero
        const L = await import('leaflet');
        window.L = L.default;

        // Luego cargar leaflet-draw
        await import('leaflet-draw');

        setIsLeafletLoaded(true);
      }
    };

    loadLeafletDraw();
  }, []);

  const {
    // Datos base
    isLoaded,

    // Estados de filtros
    filtros,
    setFiltros,
    puntos,
    filteredOptions,
    handleFiltroChange,
    handleCoordenadasUnicas,
    queryCompleted,
    errorConsulta,
    descartarErrorConsulta,

    // Estados de sidebars
    sidebarAbierto,
    setSidebarAbierto,
    rightSidebarAbiertoCuencas,
    setRightSidebarAbiertoCuencas,
    rightSidebarAbiertoSubcuencas,
    setRightSidebarAbiertoSubcuencas,
    rightSidebarAbiertoPunto,
    setRightSidebarAbiertoPunto,
    rightSidebarAbiertoShac,
    setRightSidebarAbiertoShac,
    openCuencaSidebar,
    openSubcuencaSidebar,
    openPuntoSidebar,
    openShacSidebar,

    // Datos de análisis
    cuencaAnalysis,
    cuencaLoading,
    graphicsCuencasLoading,
    graficosData,
    loadCuencaAnalysis,
    loadCuencasGraphics,
    shacAnalysis,
    shacLoading,
    graphicsShacsLoading,
    graficosShacsData,
    loadShacAnalysis,
    loadShacsGraphics,
    subcuencaAnalysis,
    subcuencaLoading,
    graphicsSubcuencasLoading,
    graficosSubcuencasData,
    loadSubcuencaAnalysis,
    loadSubcuencasGraphics,
    analisisPuntoSeleccionado,
    analisisPuntoSeleccionadoLoading,
    graphicsPuntosLoading,
    graficosPuntosData,
    loadPuntoAnalysis,
    loadPuntosGraphics,

    // API
    apiUrl,
    apiService,

    // Listas para filtros
    shacsDisponibles,
    juntasDisponibles,

    // Capa SHAC
    showShacLayer,
    setShowShacLayer
  } = useMapContext();

  const [agrupar, setAgrupar] = useState(false);
  const [initialPointsLoaded, setInitialPointsLoaded] = useState(false);

  // Consulta inicial de puntos. Vive aquí y no en el panel de filtros: en móvil el
  // panel arranca cerrado (no está montado) y el mapa igual tiene que cargar. Con
  // los filtros por defecto no necesita las cuencas, así que sale en paralelo.
  const consultaInicial = useRef(false);
  useEffect(() => {
    if (consultaInicial.current) return;
    consultaInicial.current = true;
    handleCoordenadasUnicas();
  }, []);

  useEffect(() => {
    if (isLeafletLoaded) setAgrupar(true);
  }, [isLeafletLoaded]);

  useEffect(() => {
    if (queryCompleted && !initialPointsLoaded) {
      setInitialPointsLoaded(true);
    }
  }, [queryCompleted]);

  const handleShowSidebarCuencas = React.useCallback((nomCuenca, codCuenca) => {
    registrarEvento('abrir_cuenca', { cuenca: nomCuenca });
    setSidebarAbierto(false); // el detalle pide pantalla: se retira el panel de filtros
    openCuencaSidebar();
    loadCuencaAnalysis(nomCuenca, codCuenca);
  }, [openCuencaSidebar, loadCuencaAnalysis, setSidebarAbierto]);

  const handleShowSidebarShac = React.useCallback((nombreShac, codigoShac) => {
    registrarEvento('abrir_shac', { shac: nombreShac });
    setSidebarAbierto(false); // el detalle pide pantalla: se retira el panel de filtros
    openShacSidebar();
    loadShacAnalysis(nombreShac, codigoShac);
  }, [openShacSidebar, loadShacAnalysis, setSidebarAbierto]);

  const handleShowSidebarSubcuencas = React.useCallback((nomSubcuenca, codSubcuenca, codCuenca = null, nomCuenca = null) => {
    registrarEvento('abrir_subcuenca', { subcuenca: nomSubcuenca, cuenca: nomCuenca ?? '' });
    setSidebarAbierto(false); // el detalle pide pantalla: se retira el panel de filtros
    openSubcuencaSidebar();
    loadSubcuencaAnalysis(nomSubcuenca, codSubcuenca, codCuenca, nomCuenca);
  }, [openSubcuencaSidebar, loadSubcuencaAnalysis, setSidebarAbierto]);

  const handleShowSidebarPunto = React.useCallback((punto) => {
    registrarEvento('abrir_punto', { tipo: punto?.es_pozo_subterraneo ? 'subterraneo' : 'superficial' });
    // El detalle de la obra pide pantalla: se retira el panel de filtros (se reabre con "Filtros").
    setSidebarAbierto(false);
    openPuntoSidebar();
    loadPuntoAnalysis(punto);
  }, [openPuntoSidebar, loadPuntoAnalysis, setSidebarAbierto]);


  // No renderizar hasta que Leaflet esté completamente cargado
  if (!isLeafletLoaded) {
    return (
      <div className="flex items-center justify-center h-[calc(100dvh-var(--header-h))]">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-cyan-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Cargando mapa...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden">
      <AvisoConsulta
        error={errorConsulta}
        onReintentar={() => { descartarErrorConsulta(); handleCoordenadasUnicas(); }}
        onCerrar={descartarErrorConsulta}
      />
      {!initialPointsLoaded && (
        <div role="status" aria-live="polite" className="absolute inset-0 z-[20000] flex items-center justify-center bg-white/80 backdrop-blur-sm">
          <div className="text-center">
            <div className="animate-spin rounded-full h-14 w-14 border-b-2 border-cyan-600 mx-auto mb-4"></div>
            <p className="text-gray-700 text-lg font-medium">Recolectando datos...</p>
          </div>
        </div>
      )}
      <MapContainer
        puntos={puntos}
        agrupar={agrupar}
        apiUrl={apiUrl}
        apiService={apiService}
        handleShowSidebarCuencas={handleShowSidebarCuencas}
        handleShowSidebarSubcuencas={handleShowSidebarSubcuencas}
        handleShowSidebarPunto={handleShowSidebarPunto}
        handleShowSidebarShac={handleShowSidebarShac}
        showShacLayer={showShacLayer}
        sidebarPuntoAbierto={rightSidebarAbiertoPunto}
      />

      <SidebarManager
        // Estados de sidebars
        sidebarAbierto={sidebarAbierto}
        setSidebarAbierto={setSidebarAbierto}
        rightSidebarAbiertoCuencas={rightSidebarAbiertoCuencas}
        setRightSidebarAbiertoCuencas={setRightSidebarAbiertoCuencas}
        rightSidebarAbiertoSubcuencas={rightSidebarAbiertoSubcuencas}
        setRightSidebarAbiertoSubcuencas={setRightSidebarAbiertoSubcuencas}
        rightSidebarAbiertoPunto={rightSidebarAbiertoPunto}
        setRightSidebarAbiertoPunto={setRightSidebarAbiertoPunto}
        rightSidebarAbiertoShac={rightSidebarAbiertoShac}
        setRightSidebarAbiertoShac={setRightSidebarAbiertoShac}

        // Props para SidebarFiltros
        filtros={filtros}
        setFiltros={setFiltros}
        filteredOptions={filteredOptions}
        handleCoordenadasUnicas={handleCoordenadasUnicas}
        handleFiltroChange={handleFiltroChange}
        isLoaded={isLoaded}
        puntos={puntos}
        agrupar={agrupar}
        setAgrupar={setAgrupar}
        queryCompleted={queryCompleted}
        shacsDisponibles={shacsDisponibles}
        juntasDisponibles={juntasDisponibles}
        showShacLayer={showShacLayer}
        setShowShacLayer={setShowShacLayer}

        // Props para SidebarShac
        shacAnalysis={shacAnalysis}
        shacLoading={shacLoading}
        graphicsShacsLoading={graphicsShacsLoading}
        graficosShacsData={graficosShacsData}
        loadShacsGraphics={loadShacsGraphics}

        // Props para SidebarCuenca
        cuencaAnalysis={cuencaAnalysis}
        cuencaLoading={cuencaLoading}
        graphicsCuencasLoading={graphicsCuencasLoading}
        graficosData={graficosData}
        loadCuencasGraphics={loadCuencasGraphics}

        // Props para SidebarSubcuenca
        subcuencaAnalysis={subcuencaAnalysis}
        subcuencaLoading={subcuencaLoading}
        graphicsSubcuencasLoading={graphicsSubcuencasLoading}
        graficosSubcuencasData={graficosSubcuencasData}
        loadSubcuencasGraphics={loadSubcuencasGraphics}

        // Props para SidebarPunto
        analisisPuntoSeleccionado={analisisPuntoSeleccionado}
        analisisPuntoSeleccionadoLoading={analisisPuntoSeleccionadoLoading}
        graphicsPuntosLoading={graphicsPuntosLoading}
        graficosPuntosData={graficosPuntosData}
        loadPuntosGraphics={loadPuntosGraphics}
        loadPuntoAnalysis={loadPuntoAnalysis}
        apiService={apiService}
      />
    </div>
  );
};

export default function Mapa({ apiUrl }) {
  return (
    <MapProvider apiUrl={apiUrl}>
      <MapaContent />
    </MapProvider>
  );
}