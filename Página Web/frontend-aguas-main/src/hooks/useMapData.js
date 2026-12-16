import { useState, useEffect, useMemo } from 'react';
import ApiService from '../services/apiService.js';

export const useMapData = (apiUrl) => {
  const [datosOriginales, setDatosOriginales] = useState([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [error, setError] = useState(null);
  const apiService = useMemo(() => new ApiService(apiUrl), [apiUrl]);

  useEffect(() => {
    const loadInitialData = async () => {
      try {
        setError(null);

        // Las cuencas son requeridas para que la app funcione
        const cuencasResponse = await apiService.getCuencas();
        setDatosOriginales(cuencasResponse.cuencas);

        setIsLoaded(true);
      } catch (err) {
        console.error("Error al cargar datos iniciales:", err);
        setError(err);
        setIsLoaded(false);
      }
    };

    if (apiUrl) {
      loadInitialData();
    }
  }, [apiUrl]);

  return {
    datosOriginales,
    isLoaded,
    error,
    apiService
  };
};