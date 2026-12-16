import { useEffect, useRef } from 'react';

const FOCUSABLES =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Comportamiento de un diálogo modal accesible, para compartir entre todos los
 * diálogos de la app:
 *  - el foco entra al diálogo (a [data-autofocus] si existe, si no al primer
 *    control, si no al contenedor) y vuelve a quien lo abrió al cerrar;
 *  - Escape cierra;
 *  - Tab y Shift+Tab no se escapan por detrás del diálogo;
 *  - el scroll de la página se bloquea y se restaura al valor previo.
 *
 * @param {boolean} abierto
 * @param {() => void} onClose
 * @param {React.RefObject<HTMLElement>} ref  Contenedor del diálogo (con tabIndex={-1})
 */
export function useDialogo(abierto, onClose, ref) {
  // onClose llega casi siempre como función nueva en cada render del padre: si el
  // efecto dependiera de ella se reiniciaría y el foco saltaría de un lado a otro.
  const alCerrar = useRef(onClose);
  alCerrar.current = onClose;

  useEffect(() => {
    if (!abierto) return undefined;

    const previo = document.activeElement;
    const overflowPrevio = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const contenedor = ref.current;
    const inicial = contenedor?.querySelector('[data-autofocus]')
      ?? contenedor?.querySelector(FOCUSABLES)
      ?? contenedor;
    inicial?.focus?.({ preventScroll: true });

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        alCerrar.current?.();
        return;
      }
      if (e.key !== 'Tab' || !ref.current) return;
      const items = [...ref.current.querySelectorAll(FOCUSABLES)].filter((el) => !el.disabled);
      if (!items.length) { e.preventDefault(); return; }
      const primero = items[0];
      const ultimo = items[items.length - 1];
      if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
    };
    document.addEventListener('keydown', onKey, true);

    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = overflowPrevio;
      previo?.focus?.({ preventScroll: true });
    };
  }, [abierto, ref]);
}
