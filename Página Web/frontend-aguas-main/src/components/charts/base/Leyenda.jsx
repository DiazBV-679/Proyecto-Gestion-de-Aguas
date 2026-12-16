import { INK } from './tema';

/** Marca de color de una serie: línea, línea punteada o barra. */
export function MarcaSerie({ color, trazo = 'solido', ancho = 18 }) {
  if (trazo === 'barra') {
    return <span aria-hidden="true" className="inline-block rounded-[2px]" style={{ width: 10, height: 10, background: color }} />;
  }
  return (
    <svg aria-hidden="true" width={ancho} height="8" viewBox={`0 0 ${ancho} 8`} className="shrink-0">
      <line
        x1="0" y1="4" x2={ancho} y2="4"
        stroke={color} strokeWidth="2.5" strokeLinecap="round"
        strokeDasharray={trazo === 'punteado' ? '5 3' : undefined}
      />
    </svg>
  );
}

/**
 * Leyenda que además prende y apaga las series.
 *
 * items: [{ clave, etiqueta, color, trazo?, visible }]
 * Con una sola serie no se dibuja: el título ya dice qué se grafica.
 * El texto va en tinta, no en el color de la serie; la identidad la da la marca.
 */
export default function Leyenda({ items, onToggle }) {
  if (!items || items.length < 2) return null;

  return (
    <ul className="m-0 flex list-none flex-wrap items-center gap-x-1 gap-y-1 p-0" aria-label="Series del gráfico">
      {items.map((it) => (
        <li key={it.clave}>
          {!onToggle ? (
            // Leyenda solo informativa (p. ej. barras + referencia): no hay nada que ocultar.
            <span className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center gap-2 px-2 text-xs" style={{ color: INK.primario }}>
              <MarcaSerie color={it.color} trazo={it.trazo} />
              {it.etiqueta}
            </span>
          ) : (
          <button
            type="button"
            aria-pressed={it.visible}
            title={it.visible ? `Ocultar ${it.etiqueta}` : `Mostrar ${it.etiqueta}`}
            onClick={() => onToggle?.(it.clave)}
            className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center gap-2 rounded-md px-2 text-xs transition-opacity hover:bg-[#f1f0ec] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2a78d6]"
            style={{ color: it.visible ? INK.primario : INK.apagado, opacity: it.visible ? 1 : 0.55 }}
          >
            <MarcaSerie color={it.color} trazo={it.trazo} />
            <span className={it.visible ? '' : 'line-through'}>{it.etiqueta}</span>
          </button>
          )}
        </li>
      ))}
    </ul>
  );
}
