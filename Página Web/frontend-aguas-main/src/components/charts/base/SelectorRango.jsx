import { registrarEvento } from '../../../utils/analitica';
import { INK } from './tema';

const chip = (activo) =>
  `min-h-9 pointer-coarse:min-h-11 rounded-full border px-3 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2a78d6] ${
    activo
      ? 'border-[#256abf] bg-[#256abf] text-white'
      : 'border-[#c3c2b7] bg-white text-[#52514e] hover:bg-[#f1f0ec]'
  }`;

const selectCls =
  'min-h-9 pointer-coarse:min-h-11 rounded-md border border-[#c3c2b7] bg-white px-2 text-xs text-[#0b0b0b] ' +
  'hover:border-[#898781] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2a78d6]';

/**
 * Rango de fechas del gráfico: atajos "últimos N años" y años de inicio y fin.
 * Recibe el objeto de useRangoFechas.
 */
export default function SelectorRango({ rango, grafico }) {
  if (rango.vacio || rango.anios.length < 1) return null;

  const cambio = (como) => registrarEvento('grafico_rango', { grafico, como });

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" role="group" aria-label="Rango de fechas">
      {rango.anios.length > 1 && (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Atajos de rango">
          {rango.presets.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={rango.presetActivo === n}
              className={chip(rango.presetActivo === n)}
              onClick={() => { rango.setPreset(n); cambio(`ultimos_${n}`); }}
            >
              {n === 1 ? 'Último año' : `Últimos ${n} años`}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={rango.presetActivo === 'todos'}
            className={chip(rango.presetActivo === 'todos')}
            onClick={() => { rango.setPreset('todos'); cambio('todos'); }}
          >
            Todo
          </button>
        </div>
      )}

      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs" style={{ color: INK.secundario }}>
          Desde
          <select
            className={selectCls}
            value={rango.desdeAnio ?? ''}
            onChange={(e) => { rango.setDesdeAnio(Number(e.target.value)); cambio('desde'); }}
          >
            {rango.anios.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs" style={{ color: INK.secundario }}>
          Hasta
          <select
            className={selectCls}
            value={rango.hastaAnio ?? ''}
            onChange={(e) => { rango.setHastaAnio(Number(e.target.value)); cambio('hasta'); }}
          >
            {rango.anios.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}
