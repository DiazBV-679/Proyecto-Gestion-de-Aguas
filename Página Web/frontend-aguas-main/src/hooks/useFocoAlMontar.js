import { useEffect, useRef } from 'react';

/**
 * Lleva el foco al contenedor cuando se monta (paneles laterales que se abren
 * sobre el mapa): sin esto el teclado se queda en el marcador, detrás del
 * panel. El contenedor lleva tabIndex={-1}.
 */
export function useFocoAlMontar() {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus?.({ preventScroll: true });
  }, []);
  return ref;
}
