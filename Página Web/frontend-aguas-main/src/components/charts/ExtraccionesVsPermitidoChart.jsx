import { memo, useMemo } from 'react';
import {
  ResponsiveContainer, ComposedChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine,
} from 'recharts';
import ChartCard from './base/ChartCard';
import Leyenda from './base/Leyenda';
import SelectorRango from './base/SelectorRango';
import { MarcaSerie } from './base/Leyenda';
import { useRangoFechas } from './base/useRangoFechas';
import { EJE_X, EJE_Y, GRILLA } from './base/ejes';
import { num } from './base/formatos';
import { COLOR, INK } from './base/tema';

// Por qué un año puede quedar sin extracción. El backend manda la clave; acá
// se traduce para el tooltip, porque un "-" sin explicación se lee como
// "no extrajo agua", que es justo lo contrario de lo que significa.
const MOTIVOS = {
  reinicio_o_cambio_flujometro:
    'El totalizador terminó el año más abajo de lo que empezó: hubo cambio de flujómetro o un reinicio a cero.',
  sin_avance: 'El totalizador no avanzó en el año.',
  lectura_unica: 'Solo hay una lectura de totalizador en el año.',
  sin_lectura: 'No hay lecturas de totalizador en el año.',
};

function TooltipAnual({ active, payload, label, permitidoLitros }) {
  if (!active || !payload?.length) return null;
  const fila = payload[0]?.payload;
  if (!fila) return null;

  return (
    <div className="pointer-events-none max-w-[16rem] rounded-md border bg-white px-3 py-2 text-xs shadow-md"
         style={{ borderColor: INK.grilla, color: INK.primario }}>
      <div className="mb-1 font-medium" style={{ color: INK.secundario }}>Año {label}</div>
      {fila.extraccion != null ? (
        <div className="flex items-center gap-2 py-0.5">
          <MarcaSerie color={COLOR.medido} trazo="barra" />
          <span className="font-semibold tabular-nums">{num(Math.round(fila.extraccion))} L</span>
          <span style={{ color: INK.secundario }}>Extracción</span>
        </div>
      ) : (
        <>
          <div className="py-0.5"><span className="font-semibold">Extracción: —</span></div>
          <p className="mt-0.5" style={{ color: INK.secundario }}>{MOTIVOS[fila.motivo] ?? 'Sin dato.'}</p>
        </>
      )}
      {permitidoLitros != null && (
        <div className="flex items-center gap-2 py-0.5">
          <MarcaSerie color={COLOR.autorizado} trazo="punteado" />
          <span className="font-semibold tabular-nums">{num(Math.round(permitidoLitros))} L</span>
          <span style={{ color: INK.secundario }}>Permitido</span>
        </div>
      )}
      {fila.totalizadorInicial != null && fila.totalizadorFinal != null && (
        <p className="mt-1" style={{ color: INK.apagado }}>
          Totalizador: {num(Math.round(fila.totalizadorInicial))} → {num(Math.round(fila.totalizadorFinal))} m³
        </p>
      )}
    </div>
  );
}

/**
 * Extracción anual (desde el totalizador) contra el volumen permitido por el CPA.
 * Familia "derechos": aqua para lo extraído, violeta para el permitido.
 */
const ExtraccionesVsPermitidoChart = memo(function ExtraccionesVsPermitidoChart({
  extraccionAnual = [],
  volumenAnual = null,
}) {
  // El volumen permitido viene del CPA y no se calcula desde el caudal
  // mensual (revisión DGA de la 6.4, sept. 2026). Sin volumen no hay línea.
  const permitidoLitros = volumenAnual != null ? volumenAnual * 1000 : null;

  // La extracción anual la calcula la API desde el totalizador (último del año
  // menos el primero, solo si avanzó). Acá no se recalcula nada: los años sin
  // valor llegan en null y no se dibuja barra, que es el "-" que pidió la 6.4.
  const todos = useMemo(
    () =>
      (extraccionAnual || [])
        .map((r) => ({
          año: r.anio,
          extraccion: r.extraccion_litros,
          motivo: r.motivo_sin_dato,
          totalizadorInicial: r.totalizador_inicial,
          totalizadorFinal: r.totalizador_final,
        }))
        .sort((a, b) => a.año - b.año),
    [extraccionAnual]
  );

  const rango = useRangoFechas(useMemo(() => todos.map((d) => String(d.año)), [todos]), 'todos');
  const dataAnual = useMemo(() => rango.filtrar(todos, (d) => String(d.año)), [todos, rango]);
  const añosSinDato = dataAnual.filter((d) => d.extraccion == null).length;

  const tabla = useMemo(() => ({
    columnas: [
      { clave: 'año', etiqueta: 'Año', alinear: 'izq', formato: String },
      { clave: 'extraccion', etiqueta: 'Extracción (L)', formato: (v) => num(Math.round(v)) },
      ...(permitidoLitros != null ? [{ clave: 'permitido', etiqueta: 'Permitido (L/año)', formato: (v) => num(Math.round(v)) }] : []),
      { clave: 'motivoTexto', etiqueta: 'Sin barra porque', alinear: 'izq' },
    ],
    filas: dataAnual.map((d) => ({
      ...d,
      permitido: permitidoLitros,
      motivoTexto: d.extraccion == null ? (MOTIVOS[d.motivo] ?? 'Sin dato.') : null,
    })),
  }), [dataAnual, permitidoLitros]);

  if (!todos.length) {
    return (
      <p className="text-sm" style={{ color: INK.secundario }}>
        Sin lecturas de totalizador: no se puede calcular la extracción anual.
      </p>
    );
  }

  const items = [
    { clave: 'ext', etiqueta: 'Extracción anual', color: COLOR.medido, trazo: 'barra' },
    ...(permitidoLitros != null ? [{ clave: 'perm', etiqueta: 'Permitido', color: COLOR.autorizado, trazo: 'punteado' }] : []),
  ];

  return (
    <ChartCard
      titulo="Extracciones anuales vs volumen permitido"
      subtitulo="En litros por año"
      familia="derechos"
      controles={<SelectorRango rango={rango} grafico="Extracciones anuales vs permitido" />}
      leyenda={<Leyenda items={items} />}
      tabla={tabla}
      resumen={`Extracción anual de ${dataAnual.length} años${permitidoLitros != null ? `, con un volumen permitido de ${num(Math.round(permitidoLitros))} litros por año` : ''}.`}
      pie={(
        <p className="text-xs" style={{ color: INK.secundario }}>
          Calculada desde el totalizador: última lectura del año menos la primera, solo si el
          contador avanzó.
          {añosSinDato > 0 && (
            <> {añosSinDato === 1 ? 'Hay 1 año sin barra' : `Hay ${añosSinDato} años sin barra`} por cambio de
            flujómetro, reinicio a cero o falta de lecturas.</>
          )}
        </p>
      )}
      renderGrafico={() => (
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={dataAnual} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
            <CartesianGrid {...GRILLA} />
            <XAxis dataKey="año" {...EJE_X} />
            <YAxis {...EJE_Y} width={64} />
            <Tooltip cursor={{ fill: '#f1f0ec' }} content={<TooltipAnual permitidoLitros={permitidoLitros} />} />
            <Bar dataKey="extraccion" name="Extracción anual" fill={COLOR.medido}
                 radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
            {permitidoLitros != null && (
              <ReferenceLine
                y={permitidoLitros} stroke={COLOR.autorizado} strokeWidth={2} strokeDasharray="5 3"
                ifOverflow="extendDomain"
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      )}
    />
  );
});

export default ExtraccionesVsPermitidoChart;
