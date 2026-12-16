import { useState, useCallback } from 'react';

export const useSidebarState = () => {
  // Bajo `sm` (640 px) el panel de filtros ocupa toda la pantalla: abrirlo de
  // entrada esconde el mapa, que es lo que el visitante vino a ver. Ahí arranca
  // cerrado y se abre con el botón "Filtros". Desde `sm` arranca abierto.
  const [sidebarAbierto, setSidebarAbierto] = useState(
    () => typeof window === 'undefined' || !window.matchMedia('(max-width: 639px)').matches
  );
  const [rightSidebarAbiertoCuencas, setRightSidebarAbiertoCuencas] = useState(false);
  const [rightSidebarAbiertoSubcuencas, setRightSidebarAbiertoSubcuencas] = useState(false);
  const [rightSidebarAbiertoPunto, setRightSidebarAbiertoPunto] = useState(false);
  const [rightSidebarAbiertoShac, setRightSidebarAbiertoShac] = useState(false);

  const openCuencaSidebar = useCallback(() => {
    setRightSidebarAbiertoPunto(false);
    setRightSidebarAbiertoSubcuencas(false);
    setRightSidebarAbiertoShac(false);
    setRightSidebarAbiertoCuencas(true);
  }, []);

  const openSubcuencaSidebar = useCallback(() => {
    setRightSidebarAbiertoPunto(false);
    setRightSidebarAbiertoCuencas(false);
    setRightSidebarAbiertoShac(false);
    setRightSidebarAbiertoSubcuencas(true);
  }, []);

  const openPuntoSidebar = useCallback(() => {
    setRightSidebarAbiertoCuencas(false);
    setRightSidebarAbiertoSubcuencas(false);
    setRightSidebarAbiertoShac(false);
    setRightSidebarAbiertoPunto(true);
  }, []);

  const openShacSidebar = useCallback(() => {
    setRightSidebarAbiertoCuencas(false);
    setRightSidebarAbiertoSubcuencas(false);
    setRightSidebarAbiertoPunto(false);
    setRightSidebarAbiertoShac(true);
  }, []);

  const closeRightSidebars = useCallback(() => {
    setRightSidebarAbiertoCuencas(false);
    setRightSidebarAbiertoSubcuencas(false);
    setRightSidebarAbiertoPunto(false);
    setRightSidebarAbiertoShac(false);
  }, []);

  return {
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
    closeRightSidebars
  };
};
