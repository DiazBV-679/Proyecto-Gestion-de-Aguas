import { prepararAnios, compararMEE, referenciaMEE } from '../calculosMEE.js';
import { memo, useMemo } from 'react';
import {
  ResponsiveContainer, ComposedChart, Cell, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine,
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
    'El totalizador terminó el año más abajo de lo que empezó: posible cambio de flujómetro o reinicio.',
  sin_avance: 'El totalizador no avanzó en el año.',
  lectura_unica: 'Solo hay una lectura de totalizador en el año.',
  sin_lectura: 'No hay lecturas de totalizador en el año.',
};

const AZUL_PARCIAL = '#4873a2';
const colorPeriodo = f => f.estado === 'Extremos del año' ? COLOR.medido : AZUL_PARCIAL;
const cifras = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 });

function ComparacionMEE({ filas, declaraciones }) {
  const ref = referenciaMEE(declaraciones);
  const comparables = compararMEE(filas, ref);
  if (!declaraciones?.length) return null;
  return (
    <section className="rounded-lg border border-teal-200 bg-white p-4 text-sm text-slate-800">
      <h3 className="font-semibold text-teal-900">Extracción observada y declaración MEE</h3>
      {!ref ? (
        <p className="mt-2 text-xs leading-5">No hay una referencia única, positiva y comparable para esta obra.</p>
      ) : !comparables.length ? (
        <p className="mt-2 text-xs leading-5">En el rango elegido no hay años con lecturas el 1 de enero y el 31 de diciembre y avance del contador. Los períodos parciales no se extrapolan.</p>
      ) : (
        <details className="mt-2">
          <summary className="cursor-pointer font-semibold text-teal-800">
            {ref.simulada ? 'Explorar bajo el supuesto de volumen en m³' : 'Comparar con el volumen declarado en m³'}
          </summary>
          <p className="mt-3 rounded-md bg-amber-50 p-3 text-xs leading-5 text-amber-950">
            {ref.simulada && 'Simulación con unidades pendientes de validación. '}
            Se usa como referencia la declaración {declaraciones[0].declaracion} de la versión consultada.
            No se ha verificado su vigencia histórica ni un permiso del CPA. El porcentaje no determina cumplimiento.
          </p>
          <p className="mt-3 text-xs">Referencia anual {ref.simulada ? 'supuesta' : 'declarada'} <b className="tabular-nums">{cifras.format(ref.m3)} m³</b></p>
          {comparables.map(f => (
            <div key={f.año} className="mt-3 border-t border-slate-200 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{f.año} · {cifras.format(f.observado)} m³ observados</strong>
                <span className="font-bold text-teal-800 tabular-nums">{cifras.format(f.porcentaje)} % de la referencia</span>
              </div>
              <p className="mt-1 text-xs text-slate-600">{f.dias} días con lectura · {f.cobertura} de cobertura diaria</p>
            </div>
          ))}
          <p className="mt-3 text-xs leading-5 text-slate-600">Solo se comparan años con lectura en ambos extremos y avance neto. No se extrapolan períodos parciales. Un reinicio intermedio del contador puede afectar la diferencia.</p>
        </details>
      )}
    </section>
  );
}

function TooltipAnual({ active, payload, label, permitidoLitros }) {
  if (!active || !payload?.length) return null;
  const fila = payload[0]?.payload;
  if (!fila) return null;

  return (
    <div className="pointer-events-none max-w-[16rem] rounded-md border bg-white px-3 py-2 text-xs shadow-md"
         style={{ borderColor: INK.grilla, color: INK.primario }}>
      <div className="mb-1 font-medium" style={{ color: INK.secundario }}>Año {label}</div>
      <p>{fila.estado} · {fila.periodo}</p>
      <p className="mb-1">Días con lectura {fila.dias ?? '—'} · {fila.cobertura}</p>
      {fila.extraccion != null ? (
        <div className="flex items-center gap-2 py-0.5">
          <MarcaSerie color={colorPeriodo(fila)} trazo="barra" />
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
  declaraciones = [],
}) {
  // El volumen permitido viene del CPA y no se calcula desde el caudal
  // mensual (revisión DGA de la 6.4, sept. 2026). Sin volumen no hay línea.
  const permitidoLitros = volumenAnual != null ? volumenAnual * 1000 : null;

  // La extracción anual la calcula la API desde el totalizador (último del año
  // menos el primero, solo si avanzó). Acá no se recalcula nada: los años sin
  // valor llegan en null y no se dibuja barra, que es el "-" que pidió la 6.4.
  const todos = useMemo(() => prepararAnios(extraccionAnual), [extraccionAnual]);
  const titulo = permitidoLitros == null ? 'Extracción por período observado' : 'Extracciones y volumen permitido';
  const rango = useRangoFechas(useMemo(() => todos.map((d) => String(d.año)), [todos]), 'todos');
  const dataAnual = useMemo(() => rango.filtrar(todos, (d) => String(d.año)), [todos, rango]);
  const faltantes = dataAnual.filter(d=>d.estado==='Sin lecturas').map(d=>d.año);
  const parcial = AZUL_PARCIAL;

  const tabla = useMemo(() => ({
    columnas: [
      { clave: 'año', etiqueta: 'Año', alinear: 'izq', formato: String },
      { clave: 'periodo', etiqueta: 'Intervalo (día/mes)' },
      { clave: 'dias', etiqueta: 'Días con lectura' },
      { clave: 'cobertura', etiqueta: 'Cobertura diaria' },
      { clave: 'estado', etiqueta: 'Período' },
      { clave: 'extraccion', etiqueta: 'Extracción (L)', formato: (v) => v == null ? "—" : num(Math.round(v)) },
      ...(permitidoLitros != null ? [{ clave: 'permitido', etiqueta: 'Permitido (L/año)', formato: (v) => v == null ? "—" : num(Math.round(v)) }] : []),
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
    { clave: 'ext', etiqueta: 'Extremos del año', color: COLOR.medido, trazo: 'barra' },
    { clave: 'parcial', etiqueta: 'Período parcial', color: parcial, trazo: 'barra' },
    ...(permitidoLitros != null ? [{ clave: 'perm', etiqueta: 'Permitido', color: COLOR.autorizado, trazo: 'punteado' }] : []),
  ];

  return (
    <>
    <ChartCard
      titulo={titulo}
      subtitulo="En litros entre la primera y la última lectura"
      familia="derechos"
      controles={<SelectorRango rango={rango} grafico={titulo} />}
      leyenda={<Leyenda items={items} />}
      tabla={tabla}
      resumen={`Extracción observada durante ${dataAnual.length} años del intervalo seleccionado.`}
      pie={(
        <div className="text-xs leading-5" style={{ color: INK.secundario }}>
          <p>Se resta la primera lectura de la última si el contador avanzó. Una barra parcial cubre solo las fechas indicadas. La cobertura mide días con lectura sobre días del año.</p>
          {faltantes.length > 0 && <p className="font-semibold mt-1">{faltantes.join(', ')} · Sin lecturas utilizables. No se estima extracción.</p>}
          <div className="overflow-x-auto mt-2">
            <table className="w-full text-left tabular-nums">
              <thead><tr><th>Año</th><th>Intervalo</th><th>Días</th><th>Cobertura</th><th>Estado</th></tr></thead>
              <tbody>{dataAnual.map(d=><tr key={d.año} className="border-t border-gray-100">
                <td>{d.año}</td><td className="whitespace-nowrap pr-2">{d.periodo}</td><td>{d.dias??'—'}</td>
                <td>{d.cobertura}</td><td>{d.extraccion == null ? (MOTIVOS[d.motivo] ?? 'Sin dato') : d.estado}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
      renderGrafico={() => (
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={dataAnual} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
            <CartesianGrid {...GRILLA} />
            <XAxis dataKey="año" {...EJE_X} />
            <YAxis {...EJE_Y} width={64} />
            <Tooltip cursor={{ fill: '#f1f0ec' }} content={<TooltipAnual permitidoLitros={permitidoLitros} />} />
            <Bar dataKey="extraccion" name="Extracción observada" fill={COLOR.medido}
                 radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
              {dataAnual.map(d=><Cell key={d.año} fill={colorPeriodo(d)} />)}
            </Bar>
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
    <ComparacionMEE filas={dataAnual} declaraciones={declaraciones} />
    </>
  );
});

export default ExtraccionesVsPermitidoChart;
