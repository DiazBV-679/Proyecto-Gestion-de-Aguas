import { useId, useMemo, useState } from 'react';
import PrediccionNivelChart from '../charts/PrediccionNivelChart';
import TablaDatos from '../charts/base/TablaDatos';
import { fechaLarga, num } from '../charts/base/formatos';
import { parseFechaLocal } from '../../utils/fechaLocal';
import { GRANULARIDADES, prepararModelo, predecirNivel } from '../../utils/prediccionNivelFreatico';

const CAMBIO_MIN = -50;
const CAMBIO_MAX = 100;

const diaMes = (s) => parseFechaLocal(s).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }).replace('.', '');
const hora = (s) => s.slice(11, 16);

const VISTA = {
  dia: {
    boton: 'Día a día', paso: 'Día', unidad: 'días', formatoEje: diaMes, formatoFecha: fechaLarga,
    ciclo: 'las estaciones del año', tramo: (n) => `los últimos ${n} días medidos`,
    insuficiente: `Se necesitan al menos ${GRANULARIDADES.dia.minimo} días con nivel freático medido, sin grandes vacíos, para predecir día a día.`,
  },
  hora: {
    boton: 'Hora a hora', paso: 'Hora', unidad: 'horas', formatoEje: hora,
    formatoFecha: (s) => `${fechaLarga(s)}, ${hora(s)} h`,
    ciclo: 'las horas del día', tramo: (n) => `las últimas ${n} horas medidas`,
    insuficiente: `Se necesitan al menos ${GRANULARIDADES.hora.minimo} horas con nivel freático medido, sin grandes vacíos, para predecir hora a hora.`,
  },
};

const motivoSinConsumo = (motivo, granularidad) => ({
  sin_caudal: 'Esta obra no tiene un caudal medido mayor que cero, así que no hay un consumo desde el cual proyectar.',
  pocos_datos: `Se necesitan al menos ${GRANULARIDADES[granularidad].minConsumo} ${VISTA[granularidad].unidad} con caudal y nivel freático medidos a la vez para saber cuánto influye el consumo.`,
  sin_relacion: 'En las mediciones de esta obra, el nivel freático no muestra un cambio claro cuando varía el caudal extraído, así que no se puede calcular cuánto influiría el consumo.',
}[motivo]);

const textoCambio = (cambio) => (
  cambio === 0 ? 'el consumo habitual' : `${Math.abs(cambio)} % ${cambio > 0 ? 'más' : 'menos'} de consumo`
);

const boton = (activo) =>
  `min-h-9 pointer-coarse:min-h-11 rounded-full border px-3 text-xs font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
    activo ? 'border-cyan-700 bg-cyan-700 text-white' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'
  }`;

const Opciones = ({ titulo, opciones, valor, onElegir }) => (
  <div className="flex flex-wrap items-center gap-2" role="group" aria-label={titulo}>
    <span className="text-sm font-medium text-gray-700">{titulo}</span>
    {opciones.map(([v, texto]) => (
      <button key={v} type="button" aria-pressed={valor === v} className={boton(valor === v)} onClick={() => onElegir(v)}>
        {texto}
      </button>
    ))}
  </div>
);

const Cifra = ({ etiqueta, valor, nota }) => (
  <div className="rounded bg-cyan-50 p-4 shadow-sm">
    <p className="text-xs text-gray-600">{etiqueta}</p>
    <p className="text-xl font-extrabold text-cyan-900 tabular-nums">{num(valor)} m</p>
    {nota && <p className="text-xs text-gray-600">{nota}</p>}
  </div>
);

/** "0,4 m más profundo que…" El nivel es una profundidad: más metros = agua más abajo. */
const comparar = (valor, base, referencia) => {
  const d = valor - base;
  if (Math.abs(d) < 0.01) return `Igual que ${referencia}`;
  return `${num(Math.abs(d))} m más ${d > 0 ? 'profundo' : 'cerca de la superficie'} que ${referencia}`;
};

/** Eje Y común a los dos gráficos: lo medido, las dos predicciones y el rango probable. */
const calcularDominio = ({ historia, prediccion }) => {
  const valores = [
    ...historia.map((d) => d.medido).filter((v) => v !== null),
    ...prediccion.flatMap((p) => [...p.banda, p.normal, p.consumo ?? p.normal]),
  ];
  const min = Math.min(...valores);
  const max = Math.max(...valores);
  const margen = Math.max((max - min) * 0.08, 0.05);
  const paso = max - min > 5 ? 1 : max - min > 1 ? 0.5 : 0.1;
  const redondo = (v) => Number(v.toFixed(2));
  const abajo = redondo(Math.floor((min - margen) / paso) * paso);
  return [min >= 0 ? Math.max(0, abajo) : abajo, redondo(Math.ceil((max + margen) / paso) * paso)];
};

/**
 * Apartado final del «Análisis del punto»: predicción del nivel freático, la normal y la que
 * resulta de extraer más o menos agua que lo habitual, día a día u hora a hora.
 *
 * No calcula nada por su cuenta: solo al presionar «Calcular predicción», con las opciones de ese
 * momento. Cambiar una opción no toca el resultado a la vista; avisa que hay que calcular de nuevo.
 * La serie diaria llega del panel, que ya la cargó; la horaria se pide al calcular.
 */
export default function PrediccionNivelFreatico({ serieNivel, serieCaudal, punto, codigoObra, apiService }) {
  const [granularidad, setGranularidad] = useState('dia');
  const [dias, setDias] = useState(15);
  const [cambio, setCambio] = useState(20);
  const [estado, setEstado] = useState('sin_calcular'); // 'sin_calcular' | 'calculando' | 'listo' | 'error'
  const [calculo, setCalculo] = useState(null); // lo calculado, junto con las opciones que se usaron
  const idCambio = useId();

  if (!serieNivel?.length) {
    return (
      <Marco>
        <p className="text-sm text-gray-600">Esta obra no tiene mediciones de nivel freático, así que no se puede predecir.</p>
      </Marco>
    );
  }

  const horizonte = granularidad === 'dia' ? dias : GRANULARIDADES.hora.horizontes[0];
  const calculando = estado === 'calculando';
  const desactualizado = estado === 'listo' && (
    calculo.granularidad !== granularidad || calculo.horizonte !== horizonte || calculo.cambio !== cambio
  );

  const calcular = async () => {
    setEstado('calculando');
    let series = { serieNivel, serieCaudal };
    if (granularidad === 'hora') {
      try {
        const datos = await apiService.getPuntosSerieHoraria(punto.utm_norte, punto.utm_este, codigoObra);
        series = { serieNivel: datos?.serie_horaria, serieCaudal: datos?.serie_horaria };
      } catch (error) {
        // 404 = la obra no tiene mediciones por hora; lo demás es una falla que se puede reintentar.
        if (error.response?.status !== 404) {
          setEstado('error');
          return;
        }
        series = {};
      }
    }
    const preparado = prepararModelo({ ...series, granularidad });
    setCalculo({
      granularidad, horizonte, cambio,
      vacio: preparado.vacio,
      r: preparado.ok ? predecirNivel(preparado, horizonte, cambio) : null,
    });
    setEstado('listo');
  };

  return (
    <Marco>
      <Opciones
        titulo="Ver la predicción"
        opciones={Object.entries(VISTA).map(([clave, v]) => [clave, v.boton])}
        valor={granularidad}
        onElegir={setGranularidad}
      />
      {granularidad === 'dia' ? (
        <Opciones
          titulo="Predecir los próximos"
          opciones={GRANULARIDADES.dia.horizontes.map((h) => [h, `${h} días`])}
          valor={dias}
          onElegir={setDias}
        />
      ) : (
        <p className="text-sm text-gray-600">Se calcula cada una de las {horizonte} horas que siguen a la última medición.</p>
      )}

      <div className="space-y-1">
        <label htmlFor={idCambio} className="block text-sm font-medium text-gray-700">
          ¿Cuánto cambiaría el consumo? <strong className="text-cyan-900">{cambio > 0 ? '+' : ''}{cambio} %</strong>
        </label>
        <input
          id={idCambio}
          type="range" min={CAMBIO_MIN} max={CAMBIO_MAX} step={5} value={cambio}
          onChange={(e) => setCambio(Number(e.target.value))}
          aria-valuetext={textoCambio(cambio)}
          className="h-9 w-full cursor-pointer accent-cyan-700"
        />
      </div>

      <div className="space-y-2">
        <button
          type="button"
          onClick={calcular}
          disabled={calculando}
          className="min-h-11 w-full rounded bg-green-700 px-4 text-base font-medium text-white transition-colors hover:bg-green-800 cursor-pointer disabled:cursor-wait disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2"
        >
          {calculando ? 'Calculando...' : 'Calcular predicción'}
        </button>
        <p role="status" className="text-sm text-gray-600">
          {desactualizado && 'Cambiaste las opciones. Presiona «Calcular predicción» para actualizar el resultado.'}
        </p>
      </div>

      {estado === 'error' && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          No se pudieron cargar las mediciones por hora. Vuelve a presionar «Calcular predicción».
        </p>
      )}

      {estado === 'listo' && (calculo.r ? (
        <Resultado {...calculo} />
      ) : (
        <p className="text-sm text-gray-600">
          {calculo.vacio ? 'Esta obra no tiene mediciones por hora.' : VISTA[calculo.granularidad].insuficiente}
        </p>
      ))}
    </Marco>
  );
}

/** Lo calculado, con las opciones que se usaron. Elegir otra hora solo cambia qué valor se destaca. */
function Resultado({ r, granularidad, horizonte, cambio }) {
  const [horaElegida, setHoraElegida] = useState(0); // posición entre las próximas 24 horas
  const dominio = useMemo(() => calcularDominio(r), [r]);
  const vista = VISTA[granularidad];
  const ultima = r.historia[r.historia.length - 1];
  const porHora = granularidad === 'hora';
  const final = r.prediccion[porHora ? horaElegida : r.prediccion.length - 1];
  const fechaFinal = vista.formatoFecha(final.fecha);
  const grafico = {
    historia: r.historia, prediccion: r.prediccion, dominio,
    paso: vista.paso, formatoEje: vista.formatoEje, formatoFecha: vista.formatoFecha,
    porHora, elegida: porHora ? final.fecha : undefined,
  };

  return (
    <>
      {porHora && (
        <Opciones
          titulo="Hora a ver"
          opciones={r.prediccion.map((p, n) => [n, hora(p.fecha)])}
          valor={horaElegida}
          onElegir={setHoraElegida}
        />
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <Cifra etiqueta={`Último nivel medido (${vista.formatoFecha(ultima.fecha)})`} valor={ultima.medido} />
        <Cifra
          etiqueta={`Predicción normal (${fechaFinal})`}
          valor={final.normal}
          nota={comparar(final.normal, ultima.medido, 'el último medido')}
        />
      </div>

      <PrediccionNivelChart
        {...grafico}
        titulo="Predicción normal del nivel freático"
        pie={(
          <p className="text-xs text-gray-600">
            Sigue la tendencia de la obra y, cuando hay historia suficiente, {vista.ciclo}. La zona sombreada es el rango probable (80 %).
            {r.errorMedio !== null && ` Al ocultar ${vista.tramo(horizonte)} para probar el modelo, el error medio fue de ${num(r.errorMedio)} m.`}
          </p>
        )}
      />

      <div className="space-y-4 border-t border-gray-200 pt-6">
        <h4 className="text-base font-semibold text-gray-700">Según el posible consumo</h4>

        {!r.consumo.ok ? (
          <p className="text-sm text-gray-600">{motivoSinConsumo(r.consumo.motivo, granularidad)}</p>
        ) : (
          <>
            <p className="text-sm text-gray-600">
              Consumo habitual: <strong>{num(r.consumo.habitual)} L/s</strong>. Con el cambio de {cambio > 0 ? '+' : ''}{cambio} %: <strong>{num(r.consumo.escenario)} L/s</strong>.
            </p>

            <Cifra
              etiqueta={`Predicción con ${textoCambio(cambio)} (${fechaFinal})`}
              valor={final.consumo}
              nota={comparar(final.consumo, final.normal, 'la predicción normal')}
            />

            <PrediccionNivelChart
              {...grafico}
              titulo="Predicción del nivel freático según consumo"
              conConsumo
              pie={(
                <p className="text-xs text-gray-600">
                  Según la historia de esta obra, extraer 1 L/s más de forma sostenida baja el agua unos {num(r.consumo.metrosPorLs)} m.
                  Supone que el cambio de consumo se mantiene todo el período y no considera otros pozos cercanos.
                </p>
              )}
            />
          </>
        )}
      </div>

      {porHora && (
        <div className="space-y-3 border-t border-gray-200 pt-6">
          <h4 className="text-base font-semibold text-gray-700">Detalle hora por hora</h4>
          <TablaDatos
            titulo="Predicción del nivel freático hora por hora"
            columnas={[
              { clave: 'fecha', etiqueta: 'Hora', alinear: 'izq', formato: vista.formatoFecha },
              { clave: 'normal', etiqueta: 'Normal (m)', formato: num },
              { clave: 'desde', etiqueta: 'Rango desde (m)', formato: num },
              { clave: 'hasta', etiqueta: 'Rango hasta (m)', formato: num },
              ...(r.consumo.ok ? [{ clave: 'consumo', etiqueta: `Con ${textoCambio(cambio)} (m)`, formato: num }] : []),
            ]}
            filas={r.prediccion.map((p) => ({ ...p, desde: p.banda[0], hasta: p.banda[1] }))}
          />
        </div>
      )}
    </>
  );
}

function Marco({ children }) {
  return (
    <section aria-label="Predicción del nivel freático" className="mt-10 space-y-5 border-t pt-6">
      <h3 className="text-lg font-semibold">Predicción del nivel freático</h3>
      {children}
    </section>
  );
}
