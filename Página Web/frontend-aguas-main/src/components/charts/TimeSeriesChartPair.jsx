import { useMemo, useState, useCallback, useEffect, useRef, memo } from 'react';
import {
  ResponsiveContainer, ComposedChart, Line, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ReferenceLine, Brush,
} from 'recharts';
import { resumirEnvolvente } from '../../utils/dataOptimization';
import ChartCard from './base/ChartCard';
import Leyenda from './base/Leyenda';
import SelectorRango from './base/SelectorRango';
import TooltipSerie from './base/TooltipSerie';
import { useRangoFechas } from './base/useRangoFechas';
import { EJE_X, EJE_Y, GRILLA, CURSOR, puntoActivo } from './base/ejes';
import { mesAnio, num } from './base/formatos';
import { COLOR, INK } from './base/tema';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/**
 * Mín / prom / máx de una misma medida: la banda entre mínimo y máximo (un lavado
 * del azul) con el promedio encima. Las tres son una sola medida, así que
 * comparten el azul en tres pasos de claro a oscuro, y la leyenda las distingue.
 */
function LineasMinPromMax({
  data, xKey, formatoX, visibles, valueKey, unidad, enModal,
  onClick, seleccionado, etiquetaTooltip, intervaloX,
}) {
  const kMin = `min_${valueKey}`;
  const kAvg = `avg_${valueKey}`;
  const kMax = `max_${valueKey}`;
  const hayBanda = visibles.min && visibles.max;

  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart
        data={data}
        margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
        onClick={onClick}
        style={onClick ? { cursor: 'pointer' } : undefined}
      >
        <CartesianGrid {...GRILLA} />
        <XAxis dataKey={xKey} {...EJE_X} tickFormatter={formatoX} minTickGap={32} interval={intervaloX} />
        <YAxis {...EJE_Y} />
        <Tooltip cursor={CURSOR} content={<TooltipSerie unidad={unidad} formatoEtiqueta={etiquetaTooltip} />} />
        {hayBanda && (
          <Area
            type="monotone" dataKey="banda" name="Rango" stroke="none" fill={COLOR.avg} fillOpacity={0.1}
            tooltipType="none" activeDot={false} isAnimationActive={false} legendType="none"
          />
        )}
        {visibles.max && (
          <Line type="monotone" dataKey={kMax} name="Máximo" stroke={COLOR.max} strokeWidth={1.5}
                dot={false} activeDot={puntoActivo(COLOR.max)} isAnimationActive={false} />
        )}
        {visibles.avg && (
          <Line type="monotone" dataKey={kAvg} name="Promedio" stroke={COLOR.avg} strokeWidth={2}
                dot={false} activeDot={puntoActivo(COLOR.avg)} isAnimationActive={false} />
        )}
        {visibles.min && (
          <Line type="monotone" dataKey={kMin} name="Mínimo" stroke={COLOR.min} strokeWidth={1.5}
                dot={false} activeDot={puntoActivo(COLOR.min)} isAnimationActive={false} />
        )}
        {seleccionado != null && (
          <ReferenceLine x={seleccionado} stroke={INK.primario} strokeWidth={2} strokeDasharray="4 3" ifOverflow="extendDomain" />
        )}
        {enModal && (
          <Brush dataKey={xKey} height={28} stroke={INK.eje} fill={INK.superficie}
                 tickFormatter={formatoX} travellerWidth={10} />
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

const conBanda = (d, valueKey) => {
  const min = d[`min_${valueKey}`];
  const max = d[`max_${valueKey}`];
  return { ...d, banda: min != null && max != null ? [min, max] : null };
};

/**
 * Par de gráficos de series de tiempo:
 *  - principal: mensual (o anual), con clic para elegir un período
 *  - detalle: diario del mes elegido (o mensual del año elegido)
 *
 * @param {Array}  dataMensual  [{ mes, min_<valueKey>, avg_<valueKey>, max_<valueKey> }]
 * @param {Array}  dataDiario   [{ fecha, min_<valueKey>, avg_<valueKey>, max_<valueKey> }]
 * @param {string} titulo       "Caudal"
 * @param {string} unidad       "L/s"
 * @param {string} valueKey     "caudal"
 */
const TimeSeriesChartPair = memo(function TimeSeriesChartPair({
  dataMensual = [],
  dataDiario = [],
  titulo = 'Serie de tiempo',
  unidad = '',
  valueKey = 'valor',
}) {
  const [visibles, setVisibles] = useState({ max: false, avg: true, min: false });
  const [agrupacion, setAgrupacion] = useState('mes'); // 'mes' | 'año'
  const [seleccionado, setSeleccionado] = useState(null);

  const fechas = useMemo(() => dataMensual.map((d) => d.mes), [dataMensual]);
  const rango = useRangoFechas(fechas, 2);

  // Primero recortar a la ventana, después reducir (si no, la ventana se queda con
  // las migajas de la reducción de toda la historia: cuenca 60, 9.583 días).
  // resumirEnvolvente y no un punto por bloque: son mín/prom/máx y quedarse con
  // un representante angostaba la banda.
  const mensual = useMemo(
    () => resumirEnvolvente(rango.filtrar(dataMensual, (d) => d.mes), 500, valueKey),
    [dataMensual, rango, valueKey]
  );
  // El diario solo se usa para el detalle de UN mes (31 puntos): no se reduce.
  const diario = useMemo(() => rango.filtrar(dataDiario, (d) => d.fecha), [dataDiario, rango]);

  const anual = useMemo(() => {
    const porAnio = new Map();
    for (const d of mensual) {
      const anio = d.mes.slice(0, 4);
      const a = porAnio.get(anio) ?? { periodo: anio, suma: 0, n: 0, min: Infinity, max: -Infinity };
      const avg = d[`avg_${valueKey}`];
      const mn = d[`min_${valueKey}`];
      const mx = d[`max_${valueKey}`];
      if (avg != null) { a.suma += avg; a.n += 1; }
      if (mn != null) a.min = Math.min(a.min, mn);
      if (mx != null) a.max = Math.max(a.max, mx);
      porAnio.set(anio, a);
    }
    return [...porAnio.values()]
      .sort((x, y) => x.periodo.localeCompare(y.periodo))
      .map((a) => ({
        periodo: a.periodo,
        [`avg_${valueKey}`]: a.n ? a.suma / a.n : null,
        [`min_${valueKey}`]: a.min === Infinity ? null : a.min,
        [`max_${valueKey}`]: a.max === -Infinity ? null : a.max,
      }));
  }, [mensual, valueKey]);

  const principal = useMemo(
    () => (agrupacion === 'mes' ? mensual.map((d) => ({ ...d, periodo: d.mes })) : anual).map((d) => conBanda(d, valueKey)),
    [agrupacion, mensual, anual, valueKey]
  );

  // Si el rango o la agrupación dejan afuera al período elegido, el detalle se cierra.
  const periodo = principal.some((d) => d.periodo === seleccionado) ? seleccionado : null;

  // El detalle se pinta bajo el gráfico principal, a menudo fuera de pantalla: al elegir un
  // período se lleva a la vista y se marca un instante para que se note que apareció.
  const refDetalle = useRef(null);
  useEffect(() => {
    const el = refDetalle.current;
    if (!periodo || !el) return;
    const sinMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: sinMovimiento ? 'auto' : 'smooth', block: 'nearest' });
    if (!sinMovimiento) {
      el.animate(
        [{ boxShadow: '0 0 0 3px #256abf66' }, { boxShadow: '0 0 0 0 #256abf00' }],
        { duration: 1200, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
      );
    }
  }, [periodo]);

  const detalle = useMemo(() => {
    if (!periodo) return [];
    const filas = agrupacion === 'mes'
      ? diario.filter((d) => d.fecha.startsWith(periodo)).map((d) => ({ ...d, sub: String(Number(d.fecha.slice(8, 10))) }))
      : mensual.filter((d) => d.mes.startsWith(periodo)).map((d) => ({ ...d, sub: MESES[Number(d.mes.slice(5, 7)) - 1] }));
    return filas.map((d) => conBanda(d, valueKey));
  }, [periodo, agrupacion, diario, mensual, valueKey]);

  const alternar = useCallback((clave) => setVisibles((v) => ({ ...v, [clave]: !v[clave] })), []);
  const elegir = useCallback((e) => { if (e?.activeLabel != null) setSeleccionado(String(e.activeLabel)); }, []);

  const items = [
    { clave: 'max', etiqueta: 'Máximo', color: COLOR.max, visible: visibles.max },
    { clave: 'avg', etiqueta: 'Promedio', color: COLOR.avg, visible: visibles.avg },
    { clave: 'min', etiqueta: 'Mínimo', color: COLOR.min, visible: visibles.min },
  ];
  const leyenda = <Leyenda items={items} onToggle={alternar} />;

  const columnas = (primera) => [
    { clave: 'x', etiqueta: primera, alinear: 'izq' },
    { clave: `max_${valueKey}`, etiqueta: `Máximo (${unidad})`, formato: num },
    { clave: `avg_${valueKey}`, etiqueta: `Promedio (${unidad})`, formato: num },
    { clave: `min_${valueKey}`, etiqueta: `Mínimo (${unidad})`, formato: num },
  ];

  if (!dataMensual.length) {
    return <p className="text-sm" style={{ color: INK.secundario }}>Sin datos de {titulo.toLowerCase()}.</p>;
  }

  const etiquetaPrincipal = (l) => (agrupacion === 'mes' ? mesAnio(l) : l);
  const nombreAgrupacion = agrupacion === 'mes' ? 'mensual' : 'anual';

  const controles = (
    <>
      <SelectorRango rango={rango} grafico={titulo} />
      <div className="inline-flex rounded-md border border-[#c3c2b7] p-0.5" role="group" aria-label="Agrupar por">
        {[['mes', 'Por mes'], ['año', 'Por año']].map(([valor, texto]) => (
          <button
            key={valor}
            type="button"
            aria-pressed={agrupacion === valor}
            onClick={() => { setAgrupacion(valor); setSeleccionado(null); }}
            className="min-h-8 pointer-coarse:min-h-11 rounded px-3 text-xs font-medium text-[#52514e] hover:bg-[#f1f0ec] aria-pressed:bg-[#256abf] aria-pressed:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2a78d6]"
          >
            {texto}
          </button>
        ))}
      </div>
    </>
  );

  return (
    <div className="space-y-3">
      <ChartCard
        titulo={`${titulo} ${nombreAgrupacion}`}
        subtitulo={`En ${unidad}. Haz clic en un ${agrupacion === 'mes' ? 'mes' : 'año'} para ver el detalle ${agrupacion === 'mes' ? 'diario' : 'mensual'}.`}
        familia="extraccion"
        controles={controles}
        leyenda={leyenda}
        alto="h-[260px] md:h-80 lg:h-96"
        resumen={principal.length
          ? `${titulo} ${nombreAgrupacion}: ${principal.length} períodos, de ${etiquetaPrincipal(principal[0].periodo)} a ${etiquetaPrincipal(principal[principal.length - 1].periodo)}.`
          : `${titulo}: sin datos en el rango elegido.`}
        tabla={{
          columnas: columnas(agrupacion === 'mes' ? 'Mes' : 'Año'),
          filas: principal.map((d) => ({ ...d, x: etiquetaPrincipal(d.periodo) })),
        }}
        pie={(
          // Observación 4.9: la DGA comparó el promedio con el de todas las
          // mediciones en MEE. Aquí cada obra pesa lo mismo (DISENO-DESTINO
          // §7.11), y el mínimo y el máximo son los extremos de las mediciones.
          <p className="text-xs" style={{ color: INK.secundario }}>
            Promedio: media de las obras (cada obra pesa lo mismo, reporte con la frecuencia que
            reporte). Mínimo y máximo: extremos de las mediciones.
          </p>
        )}
        extraModal={periodo && detalle.length > 0 ? (
          <div className="shrink-0 rounded-md border border-[#e1e0d9] bg-white p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold" style={{ color: INK.primario }}>
                {`${titulo} ${agrupacion === 'mes' ? 'diario' : 'mensual'} de ${agrupacion === 'mes' ? mesAnio(periodo) : periodo}`}
              </h4>
              <button type="button" onClick={() => setSeleccionado(null)}
                className="rounded-md px-2 text-xs font-medium text-[#52514e] hover:bg-[#f1f0ec] min-h-8 pointer-coarse:min-h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2a78d6]">
                Cerrar detalle
              </button>
            </div>
            <div className="h-56 sm:h-64" role="img" aria-label={`${titulo} ${agrupacion === 'mes' ? 'diario' : 'mensual'} de ${periodo}: ${detalle.length} puntos.`}>
              <LineasMinPromMax
                data={detalle} xKey="sub" visibles={visibles} valueKey={valueKey} unidad={unidad}
                formatoX={(v) => v} intervaloX={0}
                etiquetaTooltip={(l) => (agrupacion === 'mes' ? `Día ${l} de ${mesAnio(periodo)}` : `${l} de ${periodo}`)}
              />
            </div>
          </div>
        ) : null}
        renderGrafico={({ enModal }) => (
          <LineasMinPromMax
            data={principal} xKey="periodo" visibles={visibles} valueKey={valueKey} unidad={unidad}
            enModal={enModal} onClick={elegir} seleccionado={periodo}
            formatoX={etiquetaPrincipal} etiquetaTooltip={etiquetaPrincipal}
            intervaloX={agrupacion === 'mes' ? 'preserveStartEnd' : 0}
          />
        )}
      />

      {periodo && detalle.length > 0 && (
        <div ref={refDetalle} className="rounded-lg">
        <ChartCard
          titulo={`${titulo} ${agrupacion === 'mes' ? 'diario' : 'mensual'} de ${agrupacion === 'mes' ? mesAnio(periodo) : periodo}`}
          subtitulo={`En ${unidad}`}
          familia="extraccion"
          leyenda={leyenda}
          alto="h-[260px] md:h-80"
          resumen={`${titulo} ${agrupacion === 'mes' ? 'diario' : 'mensual'} de ${periodo}: ${detalle.length} puntos.`}
          tabla={{
            columnas: columnas(agrupacion === 'mes' ? 'Día' : 'Mes'),
            filas: detalle.map((d) => ({ ...d, x: d.sub })),
          }}
          accionesExtra={(
            <button
              type="button"
              onClick={() => setSeleccionado(null)}
              title="Cerrar detalle" aria-label="Cerrar detalle"
              className="inline-flex h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-md hover:bg-[#f1f0ec] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2a78d6]"
            >
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          )}
          renderGrafico={({ enModal }) => (
            <LineasMinPromMax
              data={detalle} xKey="sub" visibles={visibles} valueKey={valueKey} unidad={unidad}
              enModal={enModal} formatoX={(v) => v}
              etiquetaTooltip={(l) => (agrupacion === 'mes' ? `Día ${l} de ${mesAnio(periodo)}` : `${l} de ${periodo}`)}
              intervaloX={0}
            />
          )}
        />
        </div>
      )}
    </div>
  );
});

export default TimeSeriesChartPair;
