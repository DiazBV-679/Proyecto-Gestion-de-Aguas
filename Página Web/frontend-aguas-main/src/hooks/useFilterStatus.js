import { useState, useEffect, useRef } from 'react';
import { UI_CONFIG } from '../constants/uiConfig.js';

export const useFilterStatus = (puntos, filtros, queryCompleted) => {
  const [consultandoPuntos, setConsultandoPuntos] = useState(UI_CONFIG.LOADING_STATES.IDLE);
  const [isOpen, setIsOpen] = useState(false);
  const [hayFiltrosPendientes, setHayFiltrosPendientes] = useState(false);
  const [initialLoadDone, setInitialLoadDone] = useState(false);
  const timeoutRef = useRef(null);

  // Animación de apertura del sidebar
  useEffect(() => {
    setTimeout(() => {
      setIsOpen(true);
    }, UI_CONFIG.ANIMATIONS.SIDEBAR_DELAY);
  }, []);

  // La consulta inicial de puntos la dispara Mapa.jsx (el panel puede no estar
  // montado: en móvil arranca cerrado). Aquí solo se refleja su estado: si el
  // panel se monta con la consulta en curso, el botón arranca en "consultando".
  useEffect(() => {
    if (!initialLoadDone) {
      if (!queryCompleted) handleUpdateStateConsultandoPuntos();
      setInitialLoadDone(true);
    }
  }, []);

  // Marcar como exitoso cuando la consulta se complete (con o sin puntos)
  useEffect(() => {
    if (queryCompleted) {
      setConsultandoPuntos(UI_CONFIG.LOADING_STATES.SUCCESS);
      // Limpiar timeout de seguridad si la consulta terminó
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    }
  }, [queryCompleted]);

  // Reset status cuando cambien filtros y marcar como pendientes
  useEffect(() => {
    setConsultandoPuntos(UI_CONFIG.LOADING_STATES.IDLE);
    setHayFiltrosPendientes(true);
  }, [filtros.region, filtros.cuenca, filtros.subcuenca, filtros.subsubcuenca, filtros.tipoPunto, filtros.provincia, filtros.comuna, filtros.canal_transmision,
      filtros.habilitada, filtros.con_derecho, filtros.parte_junta,
      filtros.representa_junta, filtros.caudal_minimo, filtros.caudal_maximo, filtros.ultima_medicion]);

  // Limpiar filtros pendientes cuando se complete una consulta
  useEffect(() => {
    if (queryCompleted) {
      setHayFiltrosPendientes(false);
    }
  }, [queryCompleted]);

  // Auto-hide success state
  useEffect(() => {
    if (consultandoPuntos === UI_CONFIG.LOADING_STATES.SUCCESS) {
      const timer = setTimeout(() => {
        setConsultandoPuntos(UI_CONFIG.LOADING_STATES.IDLE);
      }, UI_CONFIG.ANIMATIONS.SUCCESS_DISPLAY_TIME);
      return () => clearTimeout(timer);
    }
  }, [consultandoPuntos]);

  // Limpiar timeout al desmontar
  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const handleUpdateStateConsultandoPuntos = () => {
    setConsultandoPuntos(UI_CONFIG.LOADING_STATES.LOADING);

    // Limpiar timeout anterior si existe
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    // Timeout de seguridad: debe superar al de la petición con sus reintentos
    // (apiService.getPuntos), si no marca error mientras la consulta sigue viva.
    timeoutRef.current = setTimeout(() => {
      setConsultandoPuntos(prev => {
        if (prev === UI_CONFIG.LOADING_STATES.LOADING) {
          console.warn('Timeout: La consulta tardó más de 4 minutos');
          return UI_CONFIG.LOADING_STATES.ERROR;
        }
        return prev;
      });
      timeoutRef.current = null;
    }, 240000);
  };

  return {
    consultandoPuntos,
    isOpen,
    setIsOpen,
    handleUpdateStateConsultandoPuntos,
    hayFiltrosPendientes
  };
};