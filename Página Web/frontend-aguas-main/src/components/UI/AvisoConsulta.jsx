/**
 * Aviso de error de la consulta de puntos. Reemplaza al alert() del navegador:
 * no bloquea la página, lo anuncia un lector de pantalla, nombra el problema y
 * ofrece reintentar. El mapa conserva el último resultado mientras tanto.
 */
export default function AvisoConsulta({ error, onReintentar, onCerrar }) {
  if (!error) return null;

  return (
    <div
      role="alert"
      className="absolute left-1/2 top-3 z-[1002] flex w-[min(92vw,34rem)] -translate-x-1/2 items-start gap-3 rounded-lg border border-red-300 bg-white p-3 text-sm text-gray-800 shadow-lg"
    >
      <svg className="mt-0.5 h-5 w-5 shrink-0 text-red-600" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5h.01" />
      </svg>
      <p className="min-w-0 flex-1 leading-snug">{error.mensaje}</p>
      <div className="flex shrink-0 items-center gap-1">
        {error.reintentable && (
          <button
            type="button"
            onClick={onReintentar}
            className="min-h-9 pointer-coarse:min-h-11 rounded-md bg-cyan-700 px-3 text-xs font-semibold text-white hover:bg-cyan-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-1"
          >
            Reintentar
          </button>
        )}
        <button
          type="button"
          onClick={onCerrar}
          aria-label="Cerrar aviso"
          className="inline-flex h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
        >
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M5 5l10 10M15 5L5 15" />
          </svg>
        </button>
      </div>
    </div>
  );
}
