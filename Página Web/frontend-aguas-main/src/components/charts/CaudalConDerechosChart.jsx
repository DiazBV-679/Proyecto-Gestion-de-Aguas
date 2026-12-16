import { useMemo, useState, useCallback, memo } from 'react';
import {
  ResponsiveContainer, ComposedChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Brush,
} from 'recharts';
import { downsampleData } from '../../utils/dataOptimization';
import { parseFechaLocal } from '../../utils/fechaLocal';
import ChartCard from './base/ChartCard';
import Leyenda from './base/Leyenda';
import SelectorRango from './base/SelectorRango';
import TooltipSerie from './base/TooltipSerie';
import { useRangoFechas } from './base/useRangoFechas';
import { EJE_X, EJE_Y, GRILLA, CURSOR, puntoActivo } from './base/ejes';
import { fechaLarga, mesAnio, num } from './base/formatos';
import { COLOR, INK } from './base/tema';

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

const PUNTOS_INLINE = 400;
const PUNTOS_MODAL = 1500;

/**
 * Caudal medido contra el autorizado (CPA) de una obra. Familia "derechos":
 * aqua para lo medido, violeta para lo autorizado.
 */
const CaudalConDerechosChart = memo(function CaudalConDerechosChart({
  data = [],
  caudalMensual = null,
  titulo = 'Caudal medido vs autorizado',
  unidad = 'L/s',
  dataKey = 'caudal',
}) {
  const [visibles, setVisibles] = useState({ medido: true, autorizado: true });
  const alternar = useCallback((k) => setVisibles((v) => ({ ...v, [k]: !v[k] })), []);

  const fechas = useMemo(() => data.map((d) => d.fecha_medicion), [data]);
  const rango = useRangoFechas(fechas, 'todos');

  // Recortar a la ventana y recién después reducir (antes se reducía primero).
  const enVentana = useMemo(() => rango.filtrar(data, (d) => d.fecha_medicion), [data, rango]);

  // El autorizado se asigna después de reducir: depende solo del mes de cada punto.
  const conAutorizado = useCallback((puntos) => (
    caudalMensual
      ? puntos.map((p) => ({
          ...p,
          caudal_autorizado: caudalMensual[MESES[parseFechaLocal(p.fecha_medicion).getMonth()]] ?? null,
        }))
      : puntos
  ), [caudalMensual]);

  const dataInline = useMemo(
    () => conAutorizado(downsampleData(enVentana, PUNTOS_INLINE, dataKey)),
    [enVentana, dataKey, conAutorizado]
  );
  const dataModal = useMemo(
    () => conAutorizado(downsampleData(enVentana, PUNTOS_MODAL, dataKey)),
    [enVentana, dataKey, conAutorizado]
  );
  const tabla = useMemo(() => ({
    columnas: [
      { clave: 'fecha_medicion', etiqueta: 'Fecha', alinear: 'izq', formato: fechaLarga },
      { clave: dataKey, etiqueta: `Medido (${unidad})`, formato: num },
      ...(caudalMensual ? [{ clave: 'caudal_autorizado', etiqueta: `Autorizado (${unidad})`, formato: num }] : []),
    ],
    filas: conAutorizado(enVentana),
  }), [enVentana, dataKey, unidad, caudalMensual, conAutorizado]);

  if (!data.length) {
    return <p className="text-sm" style={{ color: INK.secundario }}>Sin datos de caudal medido.</p>;
  }

  const items = [
    { clave: 'medido', etiqueta: 'Medido', color: COLOR.medido, visible: visibles.medido },
    ...(caudalMensual
      ? [{ clave: 'autorizado', etiqueta: 'Autorizado', color: COLOR.autorizado, trazo: 'punteado', visible: visibles.autorizado }]
      : []),
  ];

  return (
    <ChartCard
      titulo={titulo}
      subtitulo={`En ${unidad}`}
      familia="derechos"
      controles={<SelectorRango rango={rango} grafico={titulo} />}
      leyenda={<Leyenda items={items} onToggle={alternar} />}
      tabla={tabla}
      resumen={`${titulo}: ${enVentana.length} mediciones${enVentana.length ? ` entre ${fechaLarga(enVentana[0].fecha_medicion)} y ${fechaLarga(enVentana[enVentana.length - 1].fecha_medicion)}` : ''}.`}
      renderGrafico={({ enModal }) => (
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={enModal ? dataModal : dataInline} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
            <CartesianGrid {...GRILLA} />
            <XAxis dataKey="fecha_medicion" {...EJE_X} minTickGap={48} tickFormatter={mesAnio} />
            <YAxis {...EJE_Y} domain={[0, 'auto']} />
            <Tooltip cursor={CURSOR} content={<TooltipSerie unidad={unidad} formatoEtiqueta={fechaLarga} />} />
            {visibles.medido && (
              <Line type="monotone" dataKey={dataKey} name="Medido" stroke={COLOR.medido} strokeWidth={2}
                    dot={false} activeDot={puntoActivo(COLOR.medido)} isAnimationActive={false} />
            )}
            {caudalMensual && visibles.autorizado && (
              // Escalón: el autorizado vale lo mismo todo el mes. Una curva suave
              // sugeriría una transición gradual que no existe.
              <Line type="stepAfter" dataKey="caudal_autorizado" name="Autorizado" stroke={COLOR.autorizado}
                    strokeWidth={2} strokeDasharray="5 3" dot={false}
                    activeDot={puntoActivo(COLOR.autorizado)} isAnimationActive={false} />
            )}
            {enModal && (
              <Brush dataKey="fecha_medicion" height={28} stroke={INK.eje} fill={INK.superficie}
                     tickFormatter={mesAnio} travellerWidth={10} />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      )}
    />
  );
});

export default CaudalConDerechosChart;
