// Fechas de la API sin hora ("2020-12-10", "2024-11") como fecha LOCAL.
//
// new Date("2020-12-10") las interpreta como medianoche UTC, que en Chile
// (UTC-3/-4) es el día anterior: el visualizador mostraba el periodo de
// análisis un día antes (observación 2.6, OB-0303-548: "09 dic 2020" en vez de
// "10 dic 2020") y, con "AAAA-MM-01", el mes anterior. Los valores con hora
// ("2020-12-10T08:30:00", sin zona) ya se interpretan como locales y pasan tal
// cual.
const SOLO_FECHA = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/;

export const parseFechaLocal = (valor) => {
  if (valor instanceof Date) return valor;
  if (typeof valor === 'string') {
    const m = SOLO_FECHA.exec(valor.trim());
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3]) : 1);
  }
  return new Date(valor);
};
