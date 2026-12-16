import { useCallback, useMemo, useState } from 'react';
import {
  extremos, resolverRango, presetsDisponibles, presetActivo, conDesde, conHasta, enRango,
} from './rangoFechas';

/**
 * Estado del rango de fechas de un gráfico.
 *
 * @param {string[]} fechas  Fechas de la serie completa ("AAAA", "AAAA-MM" o "AAAA-MM-DD")
 * @param {number|'todos'} presetInicial  "Últimos N años" con el que arranca
 */
export function useRangoFechas(fechas, presetInicial = 'todos') {
  const [seleccion, setSeleccion] = useState({ modo: 'preset', n: presetInicial });

  const ext = useMemo(() => extremos(fechas), [fechas]);
  const rango = useMemo(() => resolverRango(ext, seleccion), [ext, seleccion]);
  const presets = useMemo(() => presetsDisponibles(ext), [ext]);
  const activo = presetActivo(ext, seleccion);

  const anios = useMemo(() => {
    if (!ext) return [];
    const desde = Number(ext.min.slice(0, 4));
    const hasta = Number(ext.max.slice(0, 4));
    return Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i);
  }, [ext]);

  const filtrar = useCallback(
    (serie, getFecha) => (ext ? serie.filter((d) => enRango(getFecha(d), rango)) : serie),
    [ext, rango]
  );

  return {
    vacio: !ext,
    anios,
    presets,
    presetActivo: activo,
    desdeAnio: rango.desdeAnio,
    hastaAnio: rango.hastaAnio,
    setPreset: (n) => setSeleccion({ modo: 'preset', n }),
    setDesdeAnio: (a) => setSeleccion(conDesde(a, rango)),
    setHastaAnio: (a) => setSeleccion(conHasta(a, rango)),
    filtrar,
  };
}
