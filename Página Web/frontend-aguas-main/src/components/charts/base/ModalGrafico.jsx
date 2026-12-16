import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { useDialogo } from '../../../hooks/useDialogo';
import { INK } from './tema';

/**
 * Modal para ver un gráfico en grande. Maneja lo que un modal accesible debe:
 * Escape y clic fuera cierran, el foco entra al diálogo y vuelve al botón que lo
 * abrió, Tab no se escapa por detrás, y el scroll de la página se bloquea.
 */
export default function ModalGrafico({ abierto, onClose, titulo, children }) {
  const dialogo = useRef(null);

  useDialogo(abierto, onClose, dialogo);

  if (!abierto) return null;

  return createPortal(
    // z por encima del navbar (z-[10001]) y del overlay de carga del mapa (z-[20000])
    <div className="fixed inset-0 z-[20002] flex items-stretch justify-center bg-black/50 sm:items-center sm:p-6"
         onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialogo} tabIndex={-1} role="dialog" aria-modal="true" aria-label={titulo}
           className="flex h-full w-full flex-col bg-[#fcfcfb] p-3 shadow-xl sm:h-[min(90vh,820px)] sm:max-w-[1200px] sm:rounded-lg sm:p-5">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h3 className="text-base font-semibold sm:text-lg" style={{ color: INK.primario }}>{titulo}</h3>
          <button data-autofocus type="button" onClick={onClose} aria-label="Cerrar"
                  className="inline-flex h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 shrink-0 items-center justify-center rounded-md hover:bg-[#f1f0ec] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2a78d6]"
                  style={{ color: INK.secundario }}>
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}
