/**
 * CSV de lo que muestra el gráfico, pensado para abrirse en Excel en es-CL:
 * separador ";", decimal "," y BOM para que las tildes no se rompan.
 */
const celda = (v) => {
  if (v == null) return '';
  if (typeof v === 'number') return String(v).replace('.', ',');
  let t = String(v);
  // Evita que Excel interprete texto como fórmula (=, +, @ al inicio).
  if (/^[=+@]/.test(t)) t = `'${t}`;
  return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

export const slug = (s) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function descargarCsv(nombre, columnas, filas) {
  const lineas = [columnas.map((c) => celda(c.etiqueta)).join(';')];
  for (const f of filas) lineas.push(columnas.map((c) => celda(f[c.clave])).join(';'));

  const blob = new Blob(['﻿' + lineas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug(nombre) || 'grafico'}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
