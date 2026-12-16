import { memo, useMemo } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import ChartCard from './base/ChartCard';
import { EJE_X, GRILLA } from './base/ejes';
import { MarcaSerie } from './base/Leyenda';
import { num } from './base/formatos';
import { COLOR, INK } from './base/tema';

function TooltipUsuario({ active, payload }) {
  const f = payload?.[0]?.payload;
  if (!active || !f) return null;
  return (
    <div className="pointer-events-none max-w-[16rem] rounded-md border bg-white px-3 py-2 text-xs shadow-md"
         style={{ borderColor: INK.grilla, color: INK.primario }}>
      <div className="mb-1 font-medium" style={{ color: INK.secundario }}>{f.nombre}</div>
      <div className="flex items-center gap-2 py-0.5">
        <MarcaSerie color={COLOR.ranking} trazo="barra" />
        <span className="font-semibold tabular-nums">{num(f.obras)}</span>
        <span style={{ color: INK.secundario }}>obras</span>
      </div>
      <div className="py-0.5" style={{ color: INK.secundario }}>
        <span className="font-semibold tabular-nums" style={{ color: INK.primario }}>{num(f.reportes ?? 0)}</span> reportes
      </div>
    </div>
  );
}

/**
 * Ranking de usuarios por cantidad de obras. Barras horizontales de un solo
 * color (la identidad es el nombre del eje, no el color), con el valor al final
 * de cada barra.
 *
 * @param {Array} data  [{ nombre, obras, reportes }] ya ordenado
 */
const TopUsuariosChart = memo(function TopUsuariosChart({ data = [], titulo = 'Top 10 usuarios', subtitulo }) {
  const tabla = useMemo(() => ({
    columnas: [
      { clave: 'nombre', etiqueta: 'Usuario', alinear: 'izq' },
      { clave: 'obras', etiqueta: 'Obras', formato: num },
      { clave: 'reportes', etiqueta: 'Reportes', formato: num },
    ],
    filas: data,
  }), [data]);

  if (!data.length) return null;

  return (
    <ChartCard
      titulo={titulo}
      subtitulo={subtitulo}
      familia="extraccion"
      alto="h-[300px] md:h-96"
      tabla={tabla}
      resumen={`${titulo}: ${data.map((d) => `${d.nombre}, ${d.obras} obras`).join('; ')}.`}
      renderGrafico={() => (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 36, left: 0, bottom: 4 }}>
            <CartesianGrid {...GRILLA} horizontal={false} vertical />
            <XAxis type="number" {...EJE_X} tickFormatter={num} />
            <YAxis
              dataKey="nombre" type="category" width={176} axisLine={false} tickLine={false}
              tick={{ fontSize: 12, fill: INK.secundario }}
              tickFormatter={(v) => (v.length > 28 ? `${v.slice(0, 27)}…` : v)}
            />
            <Tooltip cursor={{ fill: '#f1f0ec' }} content={<TooltipUsuario />} />
            <Bar dataKey="obras" name="Obras" fill={COLOR.ranking} radius={[0, 4, 4, 0]} maxBarSize={20}
                 isAnimationActive={false} label={{ position: 'right', fontSize: 12, fill: INK.secundario, formatter: num }} />
          </BarChart>
        </ResponsiveContainer>
      )}
    />
  );
});

export default TopUsuariosChart;
