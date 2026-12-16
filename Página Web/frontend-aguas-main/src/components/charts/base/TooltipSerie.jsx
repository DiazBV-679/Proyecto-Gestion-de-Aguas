import { INK } from './tema';
import { num } from './formatos';
import { MarcaSerie } from './Leyenda';

/**
 * Tooltip común: un solo recuadro con todas las series en esa X. El valor va
 * primero y en negrita, el nombre de la serie después (el lector ya tiene la
 * serie y quiere el número). La serie se identifica con una marca de línea.
 *
 * @param {(label, payload) => string} formatoEtiqueta  Título del recuadro
 * @param {(item) => number|string} [formatoValor]
 * @param {(fila) => ReactNode} [extra]  Pie opcional, recibe payload[0].payload
 */
export default function TooltipSerie({
  active, payload, label, formatoEtiqueta, unidad = '', formatoValor, extra,
}) {
  if (!active || !payload?.length) return null;

  const filas = payload.filter((p) => p.value != null && p.dataKey !== 'banda' && p.type !== 'none');
  if (!filas.length) return null;

  const fila = payload[0]?.payload;
  const titulo = formatoEtiqueta ? formatoEtiqueta(label, payload) : label;

  return (
    <div
      className="pointer-events-none max-w-[16rem] rounded-md border bg-white px-3 py-2 text-xs shadow-md"
      style={{ borderColor: INK.grilla, color: INK.primario }}
    >
      <div className="mb-1 font-medium" style={{ color: INK.secundario }}>{titulo}</div>
      {filas.map((p) => (
        <div key={p.dataKey ?? p.name} className="flex items-center gap-2 py-0.5">
          <MarcaSerie color={p.color ?? p.stroke ?? p.fill} trazo={p.strokeDasharray ? 'punteado' : 'solido'} ancho={14} />
          <span className="font-semibold tabular-nums">
            {formatoValor ? formatoValor(p) : num(p.value)}
            {unidad ? ` ${unidad}` : ''}
          </span>
          <span style={{ color: INK.secundario }}>{p.name}</span>
        </div>
      ))}
      {extra?.(fila)}
    </div>
  );
}
