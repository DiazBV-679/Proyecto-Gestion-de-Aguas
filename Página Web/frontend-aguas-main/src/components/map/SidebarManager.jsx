import React, { Suspense, lazy, useEffect } from 'react';
import SidebarFiltros from '../sidebars/SidebarFiltros.jsx';
import BotonAbrirSidebarFiltros from '../Buttons/BotonAbrirSidebarFiltros.jsx';
import Cargando from '../UI/Cargando.jsx';

// Los paneles de análisis (cuenca, subcuenca, SHAC, punto) traen los gráficos
// (Recharts y su cadena: ~1/3 del JavaScript de la app). Se cargan al abrirse el
// primero, no con la página, y se precargan cuando el navegador está en reposo.
const cargarCuenca = () => import('../sidebars/SidebarCuenca.jsx');
const cargarSubcuenca = () => import('../sidebars/SidebarSubcuenca.jsx');
const cargarPunto = () => import('../sidebars/SidebarPunto.jsx');
const cargarShac = () => import('../sidebars/SidebarShac.jsx');
const SidebarCuenca = lazy(cargarCuenca);
const SidebarSubcuenca = lazy(cargarSubcuenca);
const SidebarPunto = lazy(cargarPunto);
const SidebarShac = lazy(cargarShac);

// Mientras baja el código del panel se muestra un panel vacío del mismo tamaño.
const PanelCargando = () => (
  <div
    className="fixed inset-0 z-[1000] flex items-center justify-center bg-white
      md:absolute md:inset-auto md:right-0 md:top-0 md:h-full md:w-[24rem] md:shadow-md lg:w-[32rem] xl:w-[45rem]"
  >
    <Cargando texto="Cargando panel..." />
  </div>
);

export const SidebarManager = ({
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

  // Props para SidebarFiltros
  filtros,
  setFiltros,
  filteredOptions,
  handleCoordenadasUnicas,
  handleFiltroChange,
  isLoaded,
  puntos,
  agrupar,
  setAgrupar,
  queryCompleted,
  shacsDisponibles,
  juntasDisponibles,
  showShacLayer,
  setShowShacLayer,

  // Props para SidebarCuenca
  cuencaAnalysis,
  cuencaLoading,
  graphicsCuencasLoading,
  graficosData,
  loadCuencasGraphics,

  // Props para SidebarShac
  shacAnalysis,
  shacLoading,
  graphicsShacsLoading,
  graficosShacsData,
  loadShacsGraphics,

  // Props para SidebarSubcuenca
  subcuencaAnalysis,
  subcuencaLoading,
  graphicsSubcuencasLoading,
  graficosSubcuencasData,
  loadSubcuencasGraphics,

  // Props para SidebarPunto
  analisisPuntoSeleccionado,
  analisisPuntoSeleccionadoLoading,
  graphicsPuntosLoading,
  graficosPuntosData,
  loadPuntosGraphics,
  loadPuntoAnalysis,
  apiService
}) => {
  // Precarga en reposo: sin esto el primer clic en una cuenca u obra esperaría la
  // descarga. Se omite con "ahorro de datos" activado.
  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.connection?.saveData) return undefined;
    const pedir = window.requestIdleCallback ?? ((f) => setTimeout(f, 2500));
    const cancelar = window.cancelIdleCallback ?? clearTimeout;
    const id = pedir(() => { [cargarCuenca, cargarSubcuenca, cargarPunto, cargarShac].forEach((c) => c().catch(() => {})); });
    return () => cancelar(id);
  }, []);

  return (
    <>
      {sidebarAbierto && (
        <SidebarFiltros
          filtros={filtros}
          setFiltros={setFiltros}
          regionesUnicas={filteredOptions.regionesUnicas}
          cuencasUnicas={filteredOptions.cuencasUnicas}
          subcuencasUnicas={filteredOptions.subcuencasUnicas}
          subsubcuencasUnicas={filteredOptions.subsubcuencasUnicas}
          handleCoordenadasUnicas={handleCoordenadasUnicas}
          isLoaded={isLoaded}
          puntos={puntos}
          setSidebarAbierto={setSidebarAbierto}
          agrupar={agrupar}
          setAgrupar={setAgrupar}
          handleFiltroChange={handleFiltroChange}
          queryCompleted={queryCompleted}
          shacsDisponibles={shacsDisponibles}
          juntasDisponibles={juntasDisponibles}
          showShacLayer={showShacLayer}
          setShowShacLayer={setShowShacLayer}
        />
      )}

      {!sidebarAbierto && (
        <BotonAbrirSidebarFiltros setSidebarAbierto={setSidebarAbierto} />
      )}

      <Suspense fallback={<PanelCargando />}>
      {rightSidebarAbiertoCuencas && (
        <SidebarCuenca
          cuencaAnalysis={cuencaAnalysis}
          cuencaLoading={cuencaLoading}
          graphicsCuencasLoading={graphicsCuencasLoading}
          graficosData={graficosData}
          setRightSidebarAbiertoCuencas={setRightSidebarAbiertoCuencas}
          loadCuencasGraphics={loadCuencasGraphics}
          apiService={apiService}
        />
      )}

      {rightSidebarAbiertoShac && (
        <SidebarShac
          shacAnalysis={shacAnalysis}
          shacLoading={shacLoading}
          graphicsShacsLoading={graphicsShacsLoading}
          graficosShacsData={graficosShacsData}
          setRightSidebarAbiertoShac={setRightSidebarAbiertoShac}
          loadShacsGraphics={loadShacsGraphics}
          apiService={apiService}
        />
      )}

      {rightSidebarAbiertoSubcuencas && (
        <SidebarSubcuenca
          subcuencaAnalysis={subcuencaAnalysis}
          subcuencaLoading={subcuencaLoading}
          graphicsSubcuencasLoading={graphicsSubcuencasLoading}
          graficosData={graficosSubcuencasData}
          setRightSidebarAbiertoSubcuencas={setRightSidebarAbiertoSubcuencas}
          loadSubcuencasGraphics={loadSubcuencasGraphics}
          apiService={apiService}
        />
      )}

      {rightSidebarAbiertoPunto && (
        <SidebarPunto
          analisisPuntoSeleccionado={analisisPuntoSeleccionado}
          analisisPuntoSeleccionadoLoading={analisisPuntoSeleccionadoLoading}
          graphicsPuntosLoading={graphicsPuntosLoading}
          graficosPuntosData={graficosPuntosData}
          loadPuntosGraphics={loadPuntosGraphics}
          loadPuntoAnalysis={loadPuntoAnalysis}
          setRightSidebarAbiertoPunto={setRightSidebarAbiertoPunto}
          apiService={apiService}
        />
      )}
      </Suspense>
    </>
  );
};