import { revisarDeclaracion, mesesMEE } from '../calculosMEE.js';
import { useState, useEffect } from 'react';
import CaudalConDerechosChart from '../charts/CaudalConDerechosChart';
import ExtraccionesVsPermitidoChart from '../charts/ExtraccionesVsPermitidoChart';
import { MESES } from '../../utils/timeConstants';
import { COLOR } from '../charts/base/tema';

const MESES_ABREV = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

const NUM_ES = new Intl.NumberFormat('es-CL');

const numeroMEE = new Intl.NumberFormat('es-CL', {maximumSignificantDigits: 12});
const mostrar = v => Number.isFinite(v) ? numeroMEE.format(v) : '—';

function DeclaracionMEE({ dato, codigo }) {
  const a = revisarDeclaracion(dato);
  const aviso = a.estado === 'Requiere revisión' || a.estado === 'Diferencia menor';
  return (
    <section className="rounded-lg border border-teal-200 bg-white p-4 text-sm text-gray-800">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="font-semibold text-teal-900">Declaración MEE · {codigo}</h3>
        <span className={aviso ? 'rounded bg-amber-100 px-2 py-1 text-xs text-amber-900' : 'rounded bg-slate-100 px-2 py-1 text-xs text-slate-800'}>
          {a.estado}
        </span>
      </div>
      <p className="text-xs text-gray-600 mt-1">Registro {dato.declaracion} · Versión {dato.version_obra} · Código de tipo {dato.tipo_origen ?? '—'}</p>
      <div className="grid grid-cols-2 gap-3 my-3">
        <div className="bg-teal-50 p-3 rounded-lg"><p className="text-xs">Volumen anual de origen</p>
          <strong className="text-lg tabular-nums break-words">{mostrar(dato.volumen_origen)}</strong></div>
        <div className="bg-teal-50 p-3 rounded-lg"><p className="text-xs">{a.constante ? 'Caudal mensual de origen' : 'Meses con caudal válido'}</p>
          <strong className="text-lg tabular-nums">{a.constante ? mostrar(a.q[0]) : a.n+' / 12'}</strong>
          {a.constante && <span className="text-xs"> · 12 meses</span>}</div>
      </div>
      <p className="text-xs leading-5 text-gray-700">Unidades de origen pendientes de validación. La declaración no acredita un volumen autorizado.</p>
      <details className="mt-3 border-t border-gray-200 pt-2">
        <summary className="cursor-pointer font-semibold text-teal-800">Ver meses y cálculo de coherencia</summary>
        <table className="w-full text-xs tabular-nums my-3">
          <thead><tr><th className="text-left py-1">Mes</th><th className="text-right">Caudal de origen</th></tr></thead>
          <tbody>{mesesMEE.map((m,i)=><tr key={m} className="border-t border-gray-100">
            <td className="capitalize py-1">{m}</td><td className="text-right">{mostrar(a.q[i])}</td></tr>)}</tbody>
        </table>
        <p className="text-xs leading-5">Se suponen L/s constantes durante cada mes y un año de 365 días. La comparación usa el volumen de origen como si estuviera en m³. El guion indica un dato ausente.</p>
        {a.estimado != null ? <p className="text-xs mt-2">Estimación de prueba <b>{mostrar(a.estimado)} m³</b> · Diferencia absoluta <b>{mostrar(a.diferencia)} m³</b>. Hasta 0,5 m³ de diferencia se clasifica como menor. Dos ceros no permiten inferir unidades.</p> :
          <p className="text-xs mt-2">Se requieren doce caudales y un volumen anual, todos no negativos.</p>}
      </details>
    </section>
  );
}

export default function DerechosTab({
  punto,
  codigoObra = null,
  apiService,
  caudalData,
  graficosListos,
  graphicsPuntosLoading,
  loadPuntosGraphics,
}) {
  const [derechos, setDerechos] = useState(null);
  const [extraccionAnual, setExtraccionAnual] = useState([]);
  const [loading, setLoading] = useState(true);
  const [estadoAnual, setEstadoAnual] = useState("cargando");
  const [error, setError] = useState(null);
  const [tooltipMes, setTooltipMes] = useState(null);

  useEffect(() => {
    if (!punto?.utm_norte || !punto?.utm_este || !apiService) return;
    let vigente = true;
    setLoading(true);
    setDerechos(null);
    setError(null);
    apiService.getPuntoDerechos(punto.utm_norte, punto.utm_este, codigoObra)
      .then(data => { if (vigente) setDerechos(data); })
      .catch(err => {
        if (!vigente) return;
        if (err?.response?.status === 404) {
          setDerechos(null);
        } else {
          setError('Error al cargar derechos de agua.');
        }
      })
      .finally(() => { if (vigente) setLoading(false); });
    return () => { vigente = false; };
  }, [punto?.utm_norte, punto?.utm_este, codigoObra, apiService]);

  // La extracción anual se pide junto con los gráficos y no al abrir la
  // pestaña: solo la usa el gráfico, que está detrás del botón de carga.
  useEffect(() => {
    setExtraccionAnual([]);
    setEstadoAnual("cargando");
    if (!graficosListos || !punto?.utm_norte || !punto?.utm_este || !apiService) return;
    let vigente = true;
    apiService.getPuntoExtraccionAnual(punto.utm_norte, punto.utm_este, codigoObra)
      .then(data => { if (vigente) {setExtraccionAnual(data?.extraccion_anual ?? []); setEstadoAnual("listo");} })
      .catch(() => { if (vigente) setEstadoAnual("error"); });
    return () => { vigente = false; };
  }, [graficosListos, punto?.utm_norte, punto?.utm_este, codigoObra, apiService]);

  if (loading) {
    return (
      <div className="flex justify-center p-8">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-600" />
      </div>
    );
  }

  if (error) {
    return <p className="text-sm text-red-500 p-4">{error}</p>;
  }

  const declaraciones = derechos?.declaraciones ?? [];
  const catalogo = derechos?.catalogo ?? null;
  const desdeCatalogo = derechos?.caudal_autorizado?.fuente === 'catalogo' && !!derechos?.caudal_autorizado?.mensual_ls;
  const caudalAutorizado = desdeCatalogo ? derechos.caudal_autorizado.mensual_ls : null;

  const valores = caudalAutorizado ? MESES.map(m => caudalAutorizado[m] ?? 0) : [];
  const maxValor = Math.max(...valores, 0.001);
  // Volumen anual permitido: la DGA pidió que venga del CPA y que NO se
  // calcule (revisión de la 6.4 y observación 6.5, sept. 2026). El CPA todavía
  // no trae volumen (lo debe entregar DTI, PREGUNTAS-OSCAR.md), así que hoy no
  // hay ninguno que mostrar. El VOLUMEN_ANUAL del extracto lo registra el
  // usuario a mano: no es el del CPA y no se muestra como tal.
  const volumenCpa = null;
  const formatoLs = v => (v == null ? '—' : `${NUM_ES.format(Math.round(v * 100) / 100)} L/s`);

  return (
    <div className="space-y-4 pt-2">

      {/* Titular de la obra. Va antes de los stat boxes porque identifica a la
          obra, no es una cifra del derecho. El dato sale de la tabla base: el
          pipeline no lo arrastra a Puntos_Mapa. */}
      {derechos?.usuario_obra && (
        <div className="bg-green-50 border border-green-200 rounded-lg p-3">
          <p className="text-xs text-green-700 font-semibold mb-1">Usuario de la obra</p>
          <p className="text-sm font-bold text-green-900 break-words">{derechos.usuario_obra}</p>
        </div>
      )}

      {declaraciones.map(d => <DeclaracionMEE key={d.declaracion} dato={d} codigo={derechos.codigo_obra || codigoObra} />)}
      {!derechos && <p className="text-sm text-gray-600">Sin extracto disponible para esta obra.</p>}
      {!catalogo && !desdeCatalogo ? (
        <section className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-sm">
          <h3 className="font-semibold text-slate-800">Catálogo de Derechos Concedidos (CPA)</h3>
          <p className="mt-1 text-slate-600 text-xs leading-5">Catálogo no disponible en esta consulta. No se puede confirmar el ejercicio del derecho, el caudal autorizado ni el volumen permitido.</p>
        </section>
      ) : (<>
      {/* Stat boxes */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-center">
          {/* Solo derechos del catálogo (CPA). El tipo de derecho del extracto lo
              declara cada usuario y no es dato oficial: no se muestra. El
              catálogo no dice si el derecho es consuntivo; sí su ejercicio
              (permanente/eventual, continuo/discontinuo). */}
          <p className="text-xs text-green-700 font-semibold mb-1">Ejercicio del derecho</p>
          {catalogo?.ejercicios?.length > 0 ? (
            <p className="text-base font-bold text-green-900">{catalogo.ejercicios.join('; ')}</p>
          ) : (
            <>
              <p className="text-base font-bold text-green-900">No informado</p>
              <p className="text-xs text-gray-500 mt-1">
                El catálogo no informa el ejercicio del derecho.
              </p>
            </>
          )}
        </div>
        <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-center">
          <p className="text-xs text-green-700 font-semibold mb-1">Volumen anual permitido</p>
          <p className="text-base font-bold text-green-900">
            {volumenCpa != null
              ? `${NUM_ES.format(Math.round(volumenCpa * 10) / 10)} m³`
              : 'No informado'}
          </p>
          {volumenCpa == null && (
            <p className="text-xs text-gray-500 mt-1">
              El volumen anual del CPA aún no está disponible.
            </p>
          )}
        </div>
      </div>

      {/* Derechos del catálogo de Derechos Concedidos. El eventual se muestra
          aparte: solo se ejerce con excedentes, no es caudal asegurado. */}
      {catalogo && (
        <div className="bg-white border border-green-200 rounded-lg p-3">
          <p className="text-xs font-semibold text-green-700 mb-2">
            Derechos concedidos ({catalogo.n_derechos})
          </p>
          <div className="grid grid-cols-2 gap-3 text-center">
            <div>
              <p className="text-xs text-gray-500">Permanente (promedio anual)</p>
              <p className="text-sm font-bold text-green-900">{formatoLs(catalogo.permanente_ls)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Eventual (promedio anual)</p>
              <p className="text-sm font-bold text-green-900">{formatoLs(catalogo.eventual_ls)}</p>
            </div>
          </div>
          {catalogo.n_no_volumetricos > 0 && (
            <p className="text-xs text-gray-500 mt-2">
              {catalogo.n_no_volumetricos === 1
                ? '1 derecho está expresado en acciones o regadores y no se suma al caudal.'
                : `${catalogo.n_no_volumetricos} derechos están expresados en acciones o regadores y no se suman al caudal.`}
            </p>
          )}
        </div>
      )}

      {/* Bar chart — caudal mensual autorizado */}
      {desdeCatalogo ? (
      <div className="bg-white border border-gray-200 rounded-lg p-3">
        {/* La DGA aclaró (revisión de la 6.3, sept. 2026) que lo que se rotulaba
            "CPA" eran los caudales que el usuario registró a mano. Solo el
            catálogo de derechos se rotula CPA; el extracto se nombra como lo
            que es. Pendiente: que DTI confirme que el catálogo es el CPA. */}
        <p className="flex items-center gap-2 text-xs font-semibold text-gray-900">
          {/* Marca de la familia "derechos" (la misma de los gráficos de charts/base) */}
          <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: COLOR.autorizado }} />
          CPA (L/s)
        </p>
        <p className="text-xs text-gray-500 mb-3">
          Fuente: catálogo de Derechos Concedidos (permanente + eventual).
        </p>
        <div className="relative">
          {/* Tooltip */}
          {tooltipMes !== null && (
            <div
              className="absolute z-10 bg-white border border-gray-300 rounded px-2 py-1 text-xs shadow pointer-events-none"
              style={{
                left: `calc(${(tooltipMes / 12) * 100}% + 4px)`,
                top: '-28px',
                transform: 'translateX(-50%)',
                whiteSpace: 'nowrap',
              }}
            >
              {MESES[tooltipMes].charAt(0).toUpperCase() + MESES[tooltipMes].slice(1)}: {valores[tooltipMes].toFixed(1)} L/s
              {desdeCatalogo && catalogo?.mensual_eventual_ls?.[MESES[tooltipMes]] != null && (
                <> (eventual {catalogo.mensual_eventual_ls[MESES[tooltipMes]].toFixed(1)})</>
              )}
            </div>
          )}

          {/* Bars */}
          <div className="flex items-end gap-1" style={{ height: '80px' }}>
            {valores.map((val, i) => {
              const height = Math.round((val / maxValor) * 48);
              return (
                <div
                  key={MESES[i]}
                  className="flex-1 flex flex-col items-end justify-end cursor-pointer"
                  onMouseEnter={() => setTooltipMes(i)}
                  onMouseLeave={() => setTooltipMes(null)}
                >
                  {val > 0 && (
                    <span className="text-xs text-gray-700 font-semibold leading-none mb-0.5 w-full text-center">
                      {val % 1 === 0 ? val : val.toFixed(1)}
                    </span>
                  )}
                  <div
                    className="w-full rounded-t transition-colors"
                    style={{
                      height: `${height}px`,
                      backgroundColor: tooltipMes === i ? COLOR.autorizado : `${COLOR.autorizado}80`,
                    }}
                  />
                  <span className="text-xs text-gray-500 w-full text-center">{MESES_ABREV[i]}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-lg p-3">
          <p className="text-xs font-semibold text-gray-900">CPA (L/s)</p>
          <p className="text-sm text-gray-700 mt-1">
            {catalogo
              ? 'Esta obra figura en el catálogo de Derechos Concedidos, pero sin caudal volumétrico.'
              : 'Caudal del catálogo no disponible.'}
          </p>
        </div>
      )}

      </>)}
      {/* Time series */}
      {graficosListos ? (
        <>
          <CaudalConDerechosChart
            data={caudalData}
            caudalMensual={desdeCatalogo ? caudalAutorizado : null}
            titulo={desdeCatalogo ? 'Caudal medido vs CPA' : 'Caudal medido'}
            unidad="L/s"
          />
          {estadoAnual === "error" ? <p role="alert">No se pudo consultar el totalizador.</p> :
           estadoAnual === "cargando" ? <p role="status">Cargando totalizador…</p> :
          <ExtraccionesVsPermitidoChart
            extraccionAnual={extraccionAnual}
            volumenAnual={volumenCpa}
            declaraciones={declaraciones}
          />}
        </>
      ) : graphicsPuntosLoading === 3 ? (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <p>No se pudieron cargar los gráficos.</p>
          <button
            type="button"
            onClick={() => loadPuntosGraphics(punto.utm_norte, punto.utm_este, codigoObra)}
            className="mt-2 min-h-9 pointer-coarse:min-h-11 rounded bg-red-700 px-3 font-semibold text-white hover:bg-red-800 cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      ) : (
        <div className="flex justify-center p-4" role="status" aria-label="Cargando gráficos">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-600" />
        </div>
      )}
    </div>
  );
}
