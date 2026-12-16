import { INK } from './tema';
import { ejeY } from './formatos';

/** Props comunes de ejes y grilla: hairlines sólidas y recesivas, números en es-CL. */
export const GRILLA = { stroke: INK.grilla, vertical: false };

export const EJE_X = {
  tick: { fontSize: 12, fill: INK.apagado },
  tickLine: false,
  axisLine: { stroke: INK.eje },
  tickMargin: 8,
};

export const EJE_Y = {
  tick: { fontSize: 12, fill: INK.apagado },
  tickLine: false,
  axisLine: false,
  width: 56,
  tickFormatter: ejeY,
};

export const CURSOR = { stroke: INK.eje, strokeWidth: 1 };

/** Punto activo al pasar el mouse: anillo de 2 px del color de la superficie. */
export const puntoActivo = (color) => ({ r: 4, fill: color, stroke: INK.superficie, strokeWidth: 2 });
