import { useState, useEffect } from 'react';
import CaudalConDerechosChart from '../charts/CaudalConDerechosChart';
import ExtraccionesVsPermitidoChart from '../charts/ExtraccionesVsPermitidoChart';
import { MESES } from '../../utils/timeConstants';
import { COLOR } from '../charts/base/tema';

const MESES_ABREV = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

const NUM_ES = new Intl.NumberFormat('es-CL');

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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [tooltipMes, setTooltipMes] = useState(null);

  useEffect(() => {
    if (!punto?.utm_norte || !punto?.utm_este || !apiService) return;
    setLoading(true);
    setDerechos(null);
    setError(null);
    apiService.getPuntoDerechos(punto.utm_norte, punto.utm_este, codigoObra)
      .then(data => setDerechos(data))
      .catch(err => {
        if (err?.response?.status === 404) {
          setDerechos(null);
        } else {
          setError('Error al cargar derechos de agua.');
        }
      })
      .finally(() => setLoading(false));
  }, [punto?.utm_norte, punto?.utm_este, codigoObra, apiService]);

  // La extracción anual se pide junto con los gráficos y no al abrir la
  // pestaña: solo la usa el gráfico, que está detrás del botón de carga.
  useEffect(() => {
    if (!graficosListos || !punto?.utm_norte || !punto?.utm_este || !apiService) return;
    let vigente = true;
    apiService.getPuntoExtraccionAnual(punto.utm_norte, punto.utm_este, codigoObra)
      .then(data => { if (vigente) setExtraccionAnual(data?.extraccion_anual ?? []); })
      .catch(() => { if (vigente) setExtraccionAnual([]); });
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

  if (!derechos) {
    return (
      <p className="text-sm text-gray-500 p-4">Sin derechos de agua registrados para este punto.</p>
    );
  }

  // Caudal autorizado (observación 6.3): solo cuenta el del catálogo de Derechos
  // Concedidos (el CPA). Si la obra no está en el catálogo, o el catálogo no trae
  // caudal volumétrico para ella, NO se muestra un caudal autorizado: el extracto
  // que cada usuario registra en sus mediciones no es un dato oficial, y es mejor
  // decir que no hay derecho que presentar una cifra que no lo es.
  const catalogo = derechos.catalogo ?? null;
  const desdeCatalogo = derechos.caudal_autorizado?.fuente === 'catalogo';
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
      {derechos.usuario_obra && (
        <div className="bg-green-50 border border-green-200 rounded-lg p-3">
          <p className="text-xs text-green-700 font-semibold mb-1">Usuario de la obra</p>
          <p className="text-sm font-bold text-green-900 break-words">{derechos.usuario_obra}</p>
        </div>
      )}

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
                La obra no figura en el catálogo de Derechos Concedidos (CPA).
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
              : 'Esta obra no figura en el catálogo de Derechos Concedidos: no tiene caudal autorizado informado.'}
          </p>
        </div>
      )}

      {/* Time series */}
      {graficosListos ? (
        <>
          <CaudalConDerechosChart
            data={caudalData}
            caudalMensual={desdeCatalogo ? caudalAutorizado : null}
            titulo={desdeCatalogo ? 'Caudal medido vs CPA' : 'Caudal medido'}
            unidad="L/s"
          />
          <ExtraccionesVsPermitidoChart
            extraccionAnual={extraccionAnual}
            volumenAnual={volumenCpa}
          />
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
