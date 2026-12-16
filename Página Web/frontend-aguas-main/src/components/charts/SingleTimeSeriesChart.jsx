import { useMemo, useState, memo } from 'react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Brush,
} from 'recharts';
import { downsampleData } from '../../utils/dataOptimization';
import ChartCard from './base/ChartCard';
import SelectorRango from './base/SelectorRango';
import TooltipSerie from './base/TooltipSerie';
import { useRangoFechas } from './base/useRangoFechas';
import { EJE_X, EJE_Y, GRILLA, CURSOR, puntoActivo } from './base/ejes';
import { fechaLarga, mesAnio, num } from './base/formatos';
import { COLOR, INK } from './base/tema';

const PUNTOS_INLINE = 400;
const PUNTOS_MODAL = 1500;

/**
 * Serie de tiempo de una sola medida (caudal, nivel freático, altura
 * limnimétrica) de un punto.
 *
 * @param {Array}  data   [{ fecha_medicion, <dataKey> }]
 * @param {string} titulo
 * @param {string} unidad  "L/s", "m"...
 * @param {string} dataKey  Clave del valor en cada fila
 * @param {string} color
 * @param {boolean} allowYAxisInvert  Muestra "Invertir eje" (el nivel freático crece hacia abajo)
 */
const SingleTimeSeriesChart = memo(function SingleTimeSeriesChart({
  data = [],
  titulo = 'Serie de tiempo',
  unidad = '',
  dataKey = 'valor',
  color = COLOR.caudal,
  allowYAxisInvert = false,
}) {
  const [invertido, setInvertido] = useState(allowYAxisInvert);

  const fechas = useMemo(() => data.map((d) => d.fecha_medicion), [data]);
  const rango = useRangoFechas(fechas, 'todos');

  // Primero recortar a la ventana, después reducir: al revés la ventana queda
  // con las migajas de la reducción de toda la historia (ver dataOptimization).
  const enVentana = useMemo(() => rango.filtrar(data, (d) => d.fecha_medicion), [data, rango]);
  const dataInline = useMemo(() => downsampleData(enVentana, PUNTOS_INLINE, dataKey), [enVentana, dataKey]);
  const dataModal = useMemo(() => downsampleData(enVentana, PUNTOS_MODAL, dataKey), [enVentana, dataKey]);

  const resumen = useMemo(() => {
    const vals = enVentana.map((d) => d[dataKey]).filter((v) => typeof v === 'number');
    if (!vals.length) return `${titulo}: sin datos en el rango elegido.`;
    return `${titulo}, ${enVentana.length} mediciones entre ${fechaLarga(enVentana[0].fecha_medicion)} y ` +
      `${fechaLarga(enVentana[enVentana.length - 1].fecha_medicion)}. ` +
      `Mínimo ${num(Math.min(...vals))} ${unidad}, máximo ${num(Math.max(...vals))} ${unidad}.`;
  }, [enVentana, dataKey, titulo, unidad]);

  const tabla = useMemo(() => ({
    columnas: [
      { clave: 'fecha_medicion', etiqueta: 'Fecha', alinear: 'izq', formato: fechaLarga },
      { clave: dataKey, etiqueta: `${titulo}${unidad ? ` (${unidad})` : ''}`, formato: num },
    ],
    filas: enVentana,
  }), [enVentana, dataKey, titulo, unidad]);

  if (!data.length) {
    return <p className="text-sm" style={{ color: INK.secundario }}>Sin datos de {titulo.toLowerCase()}.</p>;
  }

  const controles = (
    <>
      <SelectorRango rango={rango} grafico={titulo} />
      {allowYAxisInvert && (
        <button
          type="button"
          aria-pressed={invertido}
          onClick={() => setInvertido((v) => !v)}
          className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border border-[#c3c2b7] px-3 text-xs font-medium text-[#52514e] hover:bg-[#f1f0ec] aria-pressed:border-[#2a78d6] aria-pressed:bg-[#e8f1fc] aria-pressed:text-[#184f95] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2a78d6]"
          title="El nivel se mide hacia abajo desde la superficie: invertir el eje pone el agua más cerca de arriba"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M7 16V4m0 0L3 8m4-4l4 4" /><path d="M17 8v12m0 0l4-4m-4 4l-4-4" />
          </svg>
          Invertir eje
        </button>
      )}
    </>
  );

  return (
    <ChartCard
      titulo={titulo}
      subtitulo={unidad ? `En ${unidad}` : undefined}
      familia="extraccion"
      controles={controles}
      resumen={resumen}
      tabla={tabla}
      renderGrafico={({ enModal }) => (
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={enModal ? dataModal : dataInline} margin={{ top: 14, right: 12, left: 0, bottom: 4 }}>
            <CartesianGrid {...GRILLA} />
            <XAxis dataKey="fecha_medicion" {...EJE_X} minTickGap={48} tickFormatter={mesAnio} />
            <YAxis {...EJE_Y} reversed={invertido} domain={[0, 'auto']} />
            <Tooltip
              cursor={CURSOR}
              content={<TooltipSerie unidad={unidad} formatoEtiqueta={fechaLarga} />}
            />
            <Line
              type="monotone" dataKey={dataKey} name={titulo} stroke={color} strokeWidth={2}
              dot={false} activeDot={puntoActivo(color)} isAnimationActive={false}
            />
            {enModal && (
              <Brush dataKey="fecha_medicion" height={28} stroke={INK.eje} fill={INK.superficie}
                     tickFormatter={mesAnio} travellerWidth={10} />
            )}
          </LineChart>
        </ResponsiveContainer>
      )}
    />
  );
});

export default SingleTimeSeriesChart;
