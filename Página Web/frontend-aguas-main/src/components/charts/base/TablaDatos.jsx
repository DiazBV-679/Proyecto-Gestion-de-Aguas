import { INK } from './tema';

const MAX_FILAS = 1000;

/**
 * Los mismos datos del gráfico como tabla. Es la alternativa accesible (lector
 * de pantalla, teclado) y la vía para leer un valor exacto sin depender del
 * tooltip.
 *
 * columnas: [{ clave, etiqueta, formato?: (valor, fila) => string, alinear?: 'izq' }]
 */
export default function TablaDatos({ columnas, filas, titulo }) {
  const visibles = filas.slice(0, MAX_FILAS);

  return (
    <div>
      <div className="max-h-[320px] overflow-auto rounded-md border" style={{ borderColor: INK.grilla }}
           tabIndex={0} role="region" aria-label={`Datos de ${titulo}`}>
        <table className="w-full border-collapse text-xs">
          <caption className="sr-only">{titulo}</caption>
          <thead className="sticky top-0 bg-[#f1f0ec]">
            <tr>
              {columnas.map((c) => (
                <th key={c.clave} scope="col"
                    className={`px-3 py-2 font-semibold ${c.alinear === 'izq' ? 'text-left' : 'text-right'}`}
                    style={{ color: INK.secundario }}>
                  {c.etiqueta}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibles.map((f, i) => (
              <tr key={i} className="border-t" style={{ borderColor: INK.grilla }}>
                {columnas.map((c, j) => {
                  const v = f[c.clave];
                  const txt = v == null ? '—' : c.formato ? c.formato(v, f) : String(v);
                  return j === 0 ? (
                    <th key={c.clave} scope="row" className="px-3 py-1.5 text-left font-normal whitespace-nowrap"
                        style={{ color: INK.primario }}>{txt}</th>
                  ) : (
                    <td key={c.clave} className="px-3 py-1.5 text-right tabular-nums" style={{ color: INK.primario }}>{txt}</td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filas.length > MAX_FILAS && (
        <p className="mt-1 text-xs" style={{ color: INK.secundario }}>
          Se muestran las primeras {MAX_FILAS.toLocaleString('es-CL')} de {filas.length.toLocaleString('es-CL')} filas.
          El CSV trae todas.
        </p>
      )}
    </div>
  );
}
