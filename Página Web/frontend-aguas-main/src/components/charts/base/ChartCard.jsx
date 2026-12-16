import { useCallback, useId, useState } from 'react';
import { registrarEvento } from '../../../utils/analitica';
import ModalGrafico from './ModalGrafico';
import TablaDatos from './TablaDatos';
import { descargarCsv } from './csv';
import { FAMILIAS, INK } from './tema';

const btnIcono =
  'inline-flex h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-md transition-colors hover:bg-[#f1f0ec] ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2a78d6] aria-pressed:bg-[#e6e5df]';

const Icono = ({ children }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
       strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

/**
 * Tarjeta común de todos los gráficos: así comparten cabecera, acciones
 * (expandir, tabla, CSV), controles, leyenda y estilo. Cada gráfico solo aporta
 * lo suyo.
 *
 * @param {string} titulo
 * @param {string} [subtitulo]
 * @param {'extraccion'|'derechos'} [familia]  Define el acento de color de la tarjeta
 * @param {ReactNode} [controles]  Rango de fechas, agrupación, etc.
 * @param {ReactNode} [leyenda]
 * @param {({enModal:boolean}) => ReactNode} renderGrafico  Dibuja el gráfico; ocupa todo el alto que se le da
 * @param {{columnas, filas}} [tabla]  Datos para la vista de tabla y el CSV
 * @param {string} [resumen]  Texto que describe el gráfico a un lector de pantalla
 * @param {ReactNode} [pie]  Notas bajo el gráfico
 * @param {ReactNode} [accionesExtra]  Botones adicionales en la cabecera
 * @param {ReactNode} [extraModal]  Contenido que aparece bajo el gráfico solo en el modal (p. ej. un detalle que en la tarjeta va aparte)
 */
export default function ChartCard({
  titulo, subtitulo, familia = 'extraccion', controles, leyenda, renderGrafico,
  tabla, resumen, pie, accionesExtra, extraModal, alto = 'h-[260px] md:h-80',
}) {
  const [expandido, setExpandido] = useState(false);
  const [vista, setVista] = useState('grafico'); // 'grafico' | 'tabla'
  const idResumen = useId();

  const cerrar = useCallback(() => setExpandido(false), []);
  const acento = (FAMILIAS[familia] ?? FAMILIAS.extraccion).acento;
  const hayTabla = tabla && tabla.filas.length > 0;

  const alternarVista = () => {
    const sig = vista === 'grafico' ? 'tabla' : 'grafico';
    setVista(sig);
    if (sig === 'tabla') registrarEvento('grafico_tabla', { grafico: titulo });
  };

  const csv = () => {
    registrarEvento('grafico_csv', { grafico: titulo });
    descargarCsv(titulo, tabla.columnas, tabla.filas);
  };

  const abrir = () => {
    setExpandido(true);
    registrarEvento('grafico_expandir', { grafico: titulo });
  };

  const cuerpo = (enModal) => (
    <div className={enModal ? 'flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto' : 'space-y-3'}>
      {controles && <div className="flex flex-wrap items-center gap-x-4 gap-y-2">{controles}</div>}
      {leyenda}
      {vista === 'tabla' && hayTabla ? (
        <TablaDatos columnas={tabla.columnas} filas={tabla.filas} titulo={titulo} />
      ) : (
        <div
          role="img"
          aria-labelledby={resumen ? `${idResumen}-${enModal ? 'm' : 'i'}` : undefined}
          aria-label={resumen ? undefined : titulo}
          className={enModal ? 'min-h-[280px] flex-1 shrink-0' : alto}
        >
          {renderGrafico({ enModal })}
        </div>
      )}
      {resumen && <p id={`${idResumen}-${enModal ? 'm' : 'i'}`} className="sr-only">{resumen}</p>}
      {enModal && extraModal}
      {pie}
    </div>
  );

  return (
    <section
      className="rounded-lg border bg-[#fcfcfb] p-3"
      style={{ borderColor: INK.grilla }}
      aria-label={titulo}
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="flex items-center gap-2 text-sm font-semibold" style={{ color: INK.primario }}>
            {/* La familia (extracción / derechos) se marca con su color junto al título; el
                título ya dice de qué se trata, así que la marca es decorativa. */}
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: acento }} />
            {titulo}
          </h4>
          {subtitulo && <p className="text-xs" style={{ color: INK.secundario }}>{subtitulo}</p>}
        </div>
        <div className="flex shrink-0 items-center" style={{ color: INK.secundario }}>
          {accionesExtra}
          {hayTabla && (
            <button type="button" className={btnIcono} aria-pressed={vista === 'tabla'}
                    title={vista === 'tabla' ? 'Ver gráfico' : 'Ver como tabla'}
                    aria-label={vista === 'tabla' ? 'Ver gráfico' : 'Ver como tabla'} onClick={alternarVista}>
              <Icono>
                {vista === 'tabla'
                  ? <><path d="M3 3v18h18" /><path d="M7 15l4-5 3 3 5-7" /></>
                  : <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M3 15h18M9 4v16" /></>}
              </Icono>
            </button>
          )}
          {hayTabla && (
            <button type="button" className={btnIcono} title="Descargar CSV" aria-label="Descargar CSV" onClick={csv}>
              <Icono><path d="M12 4v11m0 0l-4-4m4 4l4-4" /><path d="M5 19h14" /></Icono>
            </button>
          )}
          <button type="button" className={btnIcono} title="Ampliar gráfico"
                  aria-label="Ampliar gráfico" onClick={abrir}>
            <Icono><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" /></Icono>
          </button>
        </div>
      </div>

      {cuerpo(false)}

      <ModalGrafico abierto={expandido} onClose={cerrar} titulo={titulo}>
        {subtitulo && <p className="-mt-2 mb-2 text-xs" style={{ color: INK.secundario }}>{subtitulo}</p>}
        {cuerpo(true)}
      </ModalGrafico>
    </section>
  );
}
