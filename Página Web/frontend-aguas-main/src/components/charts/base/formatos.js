import { parseFechaLocal } from '../../../utils/fechaLocal';
import { formatNumberCL } from '../../../utils/formatNumberCL';

const COMPACTO = new Intl.NumberFormat('es-CL', { notation: 'compact', maximumFractionDigits: 1 });

export const num = formatNumberCL;

/** Eje Y: completo bajo 10.000 (0 / 1.000 / 2.000) y compacto desde ahí (10 mil / 1,5 M). */
export const ejeY = (v) => (Math.abs(v) >= 10000 ? COMPACTO.format(v) : formatNumberCL(v));

const sinPunto = (s) => s.replace('.', '');

/** "10 dic 2020" */
export const fechaLarga = (s) =>
  sinPunto(
    parseFechaLocal(s).toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' })
  );

/** "dic 2020" */
export const mesAnio = (s) =>
  sinPunto(parseFechaLocal(s).toLocaleDateString('es-CL', { month: 'short', year: 'numeric' }));
