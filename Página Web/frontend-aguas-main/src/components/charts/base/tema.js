/**
 * Tema común de los gráficos.
 *
 * Los colores de las series salen de la paleta validada con scripts/validate_palette.js (modo
 * claro, superficie #fcfcfb): [azul, naranja] y [aqua, violeta] pasan las cinco
 * pruebas. El aqua queda en 2,74:1 sobre la superficie, por debajo de 3:1, así
 * que quien lo usa debe ofrecer vista de tabla y leyenda visible: ChartCard
 * trae las dos.
 *
 * Dos familias, a pedido de la DGA, para que se distingan de un vistazo:
 *   - extracción (caudal, nivel, altura, resúmenes de cuenca): azul. La altura
 *     limnimétrica va en naranja, igual que el marcador de extracción
 *     superficial del mapa (constants/mapConfig.js).
 *   - derechos (caudal medido vs autorizado, extracción vs permitido): aqua
 *     para lo medido y violeta para lo autorizado o permitido.
 *
 * El texto nunca lleva el color de la serie: la identidad la da la marca de
 * color junto al texto.
 */

export const INK = {
  primario: '#0b0b0b',
  secundario: '#52514e',
  apagado: '#6b6a64', // 5,28:1 sobre la superficie (ticks y notas pequeñas)
  grilla: '#e1e0d9',
  eje: '#c3c2b7',
  superficie: '#fcfcfb',
};

export const COLOR = {
  // extracción
  caudal: '#2a78d6',
  nivelFreatico: '#2a78d6',
  alturaLimnimetrica: '#eb6834',
  ranking: '#2a78d6',
  // mín / prom / máx de una misma medida: tres pasos de un solo azul
  min: '#86b6ef',
  avg: '#2a78d6',
  max: '#184f95',
  // derechos
  medido: '#1baf7a',
  autorizado: '#6250d6',
};

export const FAMILIAS = {
  extraccion: { acento: COLOR.caudal },
  derechos: { acento: COLOR.autorizado },
};
