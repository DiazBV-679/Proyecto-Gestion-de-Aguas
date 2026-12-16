/**
 * Indicador de carga de los paneles. Reemplaza al TrophySpin de
 * react-loading-indicators (116 KB de fuente en el bundle para un solo spinner).
 * Se anuncia como estado para lectores de pantalla y respeta reduced-motion.
 */
export default function Cargando({ texto = 'Cargando...' }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 text-sm text-gray-700">
      <span
        aria-hidden="true"
        className="h-10 w-10 animate-spin rounded-full border-4 border-cyan-100 border-t-cyan-700 motion-reduce:animate-none motion-reduce:border-t-cyan-700"
      />
      <span>{texto}</span>
    </div>
  );
}
