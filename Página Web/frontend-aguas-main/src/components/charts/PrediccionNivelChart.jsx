import { useMemo } from 'react';
import {
  ResponsiveContainer, ComposedChart, Line, Area, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine,
} from 'recharts';
import ChartCard from './base/ChartCard';
import Leyenda from './base/Leyenda';
import TooltipSerie from './base/TooltipSerie';
import { EJE_X, EJE_Y, GRILLA, CURSOR, puntoActivo } from './base/ejes';
import { fechaLarga, num } from './base/formatos';
import { COLOR, INK } from './base/tema';

const SERIE = {
  medido: { nombre: 'Medido', color: COLOR.nivelFreatico },
  normal: { nombre: 'Predicción normal', color: COLOR.max, trazo: '6 4' },
  consumo: { nombre: 'Predicción según consumo', color: COLOR.alturaLimnimetrica, trazo: '2 4' },
};

/**
 * Nivel freático medido y su predicción, por día o por hora.
 *
 * @param {Array}  historia     [{ fecha, medido }]
 * @param {Array}  prediccion   [{ fecha, normal, banda, consumo? }]
 * @param {string}  paso         "Día" u "Hora": título de la primera columna de la tabla
 * @param {(fecha: string) => string} formatoEje, formatoFecha  Fecha corta (eje) y completa (recuadro y tabla)
 * @param {boolean} porHora      Marca cada hora con un punto y su etiqueta, y señala el cambio de día
 * @param {string}  [elegida]    Fecha de la predicción elegida, para señalarla
 * @param {boolean} conConsumo  true: compara con el escenario de consumo; false: muestra el rango probable
 * @param {[number, number]} dominio  Eje Y común a los dos gráficos, para poder compararlos
 */
export default function PrediccionNivelChart({
  titulo, historia, prediccion, paso, formatoEje, formatoFecha, porHora = false, elegida, conConsumo = false, dominio, pie,
}) {
  const claves = conConsumo ? ['medido', 'normal', 'consumo'] : ['medido', 'normal'];

  const filas = useMemo(() => {
    const pasado = [...historia];
    // Las líneas de la predicción nacen en la última medición, para que no quede un corte.
    const ultimo = pasado[pasado.length - 1];
    pasado[pasado.length - 1] = {
      ...ultimo, normal: ultimo.medido, consumo: ultimo.medido, banda: [ultimo.medido, ultimo.medido], union: true,
    };
    return [...pasado, ...prediccion];
  }, [historia, prediccion]);

  const medianoches = porHora ? filas.filter((f) => f.fecha.endsWith('T00:00')).map((f) => f.fecha) : [];
  const fechaUltima = historia[historia.length - 1].fecha;
  const final = prediccion[prediccion.length - 1];
  const valorFinal = conConsumo ? final.consumo : final.normal;

  const columnas = [
    { clave: 'fecha', etiqueta: paso, alinear: 'izq', formato: formatoFecha },
    { clave: 'medido', etiqueta: 'Medido (m)', formato: num },
    { clave: 'normal', etiqueta: 'Predicción normal (m)', formato: num },
    ...(conConsumo
      ? [{ clave: 'consumo', etiqueta: 'Predicción según consumo (m)', formato: num }]
      : [
          { clave: 'desde', etiqueta: 'Rango probable, desde (m)', formato: num },
          { clave: 'hasta', etiqueta: 'Rango probable, hasta (m)', formato: num },
        ]),
  ];
  const filasTabla = [
    ...historia,
    ...prediccion.map((p) => ({ ...p, desde: p.banda[0], hasta: p.banda[1] })),
  ];

  return (
    <ChartCard
      titulo={titulo}
      subtitulo="Profundidad del agua, en metros. Más abajo en el gráfico = agua más profunda."
      familia="extraccion"
      leyenda={(
        <Leyenda items={claves.map((c) => ({
          clave: c, etiqueta: SERIE[c].nombre, color: SERIE[c].color, trazo: SERIE[c].trazo ? 'punteado' : 'solido', visible: true,
        }))} />
      )}
      resumen={`${titulo}. Última medición, ${formatoFecha(fechaUltima)}: ${num(historia[historia.length - 1].medido)} m. ` +
        `Predicción para ${formatoFecha(final.fecha)}: ${num(valorFinal)} m.`}
      tabla={{ columnas, filas: filasTabla }}
      pie={pie}
      renderGrafico={({ enModal }) => (
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={filas} margin={{ top: 20, right: 16, left: 0, bottom: 4 }}>
            <CartesianGrid {...GRILLA} />
            <XAxis
              dataKey="fecha" {...EJE_X} tickFormatter={formatoEje}
              // Por hora las etiquetas van en vertical: así cabe una por cada hora. En pantallas
              // angostas no caben todas y Recharts deja las que alcanzan (los puntos siguen siendo 1 por hora).
              {...(porHora ? {
                angle: -90, textAnchor: 'end', height: 48, dy: 4, tickMargin: 4, minTickGap: 0,
                tick: { ...EJE_X.tick, fontSize: 11 },
                interval: enModal || window.innerWidth >= 1024 ? 0 : 'preserveStartEnd',
              } : { minTickGap: 36 })}
            />
            <YAxis {...EJE_Y} reversed domain={dominio} allowDataOverflow />
            <Tooltip
              cursor={CURSOR}
              content={({ payload, ...resto }) => (
                <TooltipSerie
                  {...resto}
                  // En el punto de unión las tres líneas valen lo mismo: solo se muestra lo medido.
                  payload={payload?.filter((p) => !(p.payload.union && p.dataKey !== 'medido'))}
                  unidad="m"
                  formatoEtiqueta={formatoFecha}
                  extra={(fila) => (!conConsumo && fila.banda && !fila.union ? (
                    <div className="pt-1" style={{ color: INK.secundario }}>
                      Rango probable: {num(fila.banda[0])} a {num(fila.banda[1])} m
                    </div>
                  ) : null)}
                />
              )}
            />
            {!conConsumo && (
              <Area
                type="linear" dataKey="banda" name="Rango probable" stroke="none" fill={SERIE.normal.color}
                fillOpacity={0.12} tooltipType="none" activeDot={false} isAnimationActive={false} legendType="none"
              />
            )}
            <ReferenceLine
              x={fechaUltima} stroke={INK.eje}
              label={{ value: 'Última medición', position: 'top', fontSize: 11, fill: INK.apagado }}
            />
            {medianoches.map((f) => (
              <ReferenceLine
                key={f} x={f} stroke={INK.eje} strokeDasharray="2 3"
                label={{ value: fechaLarga(f), position: 'insideBottomLeft', fontSize: 11, fill: INK.apagado }}
              />
            ))}
            {elegida && <ReferenceLine x={elegida} stroke={INK.primario} strokeDasharray="4 3" />}
            {claves.map((c) => (
              <Line
                key={c} type="linear" dataKey={c} name={SERIE[c].nombre} stroke={SERIE[c].color} strokeWidth={2}
                strokeDasharray={SERIE[c].trazo} strokeLinecap="round" connectNulls={c === 'medido'}
                dot={porHora ? { r: 2.5, fill: SERIE[c].color, strokeWidth: 0 } : false} activeDot={puntoActivo(SERIE[c].color)} isAnimationActive={false}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      )}
    />
  );
}
