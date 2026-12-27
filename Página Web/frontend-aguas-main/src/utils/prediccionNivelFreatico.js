/**
 * Predicción del nivel freático de una obra, calculada con sus propias mediciones, día a día
 * u hora a hora.
 *
 * El nivel freático es la profundidad del agua medida desde la superficie: un valor
 * MAYOR significa que el agua está MÁS ABAJO.
 *
 * 1. Predicción normal: tendencia + ciclo (del año o del día), ajustados por mínimos
 *    cuadrados, más la persistencia del último desvío (AR(1)).
 * 2. Predicción según consumo: la normal más el efecto de extraer más o menos que lo
 *    habitual. Ese efecto se estima con la historia de la obra (caudal vs. nivel). Si la
 *    historia no muestra una relación clara, no se inventa: se devuelve el motivo.
 *
 * Son funciones puras, sin React ni red: para usar otro modelo (por ejemplo, uno servido por
 * la base de datos) basta con reemplazar `predecirNivel` y mantener la forma de lo que devuelve.
 */

const HORA_MS = 3600000;

/**
 * Lo que cambia entre predecir por día y por hora. Todo se cuenta en pasos (días u horas).
 * `ciclo`: largo del ciclo que se repite. `minCiclo` y `minTendencia`: historia necesaria para
 * reconocerlos. `memorias`: cuánto pesa en el nivel la extracción de los pasos anteriores.
 */
export const GRANULARIDADES = {
  dia: {
    ms: 24 * HORA_MS, horizontes: [7, 15, 30], historiaVisible: 60,
    ventana: 3 * 365, minimo: 14, minConsumo: 60,
    ciclo: 365.25, minCiclo: 540, minTendencia: 60,
    memorias: [0, 0.5, 0.8, 0.9, 0.95, 0.98], recientes: 30,
  },
  hora: {
    ms: HORA_MS, horizontes: [24], historiaVisible: 6,
    ventana: 60 * 24, minimo: 48, minConsumo: 120,
    ciclo: 24, minCiclo: 72, minTendencia: 14 * 24,
    memorias: [0, 0.5, 0.8, 0.9, 0.95, 0.99], recientes: 14 * 24,
  },
};

const COBERTURA_MINIMA = 0.25; // con menos de 1 de cada 4 pasos medidos no hay detalle que predecir
const PHI_MAX = 0.995;
const CONFIANZA = 0.8;         // rango probable
const MIN_ERRORES = 10;
const T_MINIMO = 2.5;          // exigencia para aceptar la relación consumo-nivel

/** Paso (día u hora) al que pertenece una fecha de la API: "AAAA-MM-DD" o "AAAA-MM-DDTHH:MM". */
const aPaso = (fecha, g) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}))?/.exec(String(fecha ?? ''));
  // Date.UTC solo como calendario: la hora se conserva tal como viene, sin cambio de horario.
  return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0)) / g.ms) : null;
};
const aFecha = (i, g) => new Date(i * g.ms).toISOString().slice(0, g.ms === HORA_MS ? 16 : 10);

const media = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Un valor (el promedio) por paso: [{ i, valor }], ordenado, solo pasos con dato. */
function agrupar(serie, clave, g) {
  const pasos = new Map();
  for (const fila of serie ?? []) {
    const i = aPaso(fila.fecha_medicion, g);
    const crudo = fila[clave];
    if (i === null || crudo === null || crudo === undefined || crudo === '') continue;
    const v = Number(crudo);
    if (!Number.isFinite(v)) continue;
    const p = pasos.get(i) ?? { suma: 0, n: 0 };
    p.suma += v;
    p.n += 1;
    pasos.set(i, p);
  }
  return [...pasos].map(([i, p]) => ({ i, valor: p.suma / p.n })).sort((a, b) => a.i - b.i);
}

/** Descarta valores absurdos (p. ej. 9999 de un sensor desconectado) para que no tuerzan el ajuste. */
function sinAtipicos(datos) {
  const orden = datos.map((d) => d.valor).sort((a, b) => a - b);
  const p10 = orden[Math.floor(orden.length * 0.1)];
  const p90 = orden[Math.floor((orden.length - 1) * 0.9)];
  // Al menos 1 m: en un pozo muy estable, un descenso real por bombeo no es un error.
  const margen = 3 * Math.max(p90 - p10, 1);
  return datos.filter((d) => d.valor >= p10 - margen && d.valor <= p90 + margen);
}

/** Inversa por Gauss-Jordan con pivoteo; null si la matriz es singular. */
function invertir(A) {
  const n = A.length;
  const M = A.map((f, r) => [...f, ...f.map((_, c) => (r === c ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-10) return null;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c];
    M[c] = M[c].map((v) => v / d);
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      if (f !== 0) M[r] = M[r].map((v, k) => v - f * M[c][k]);
    }
  }
  return M.map((f) => f.slice(n));
}

const punto = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0);

function minimosCuadrados(X, y) {
  const k = X[0]?.length;
  const gl = y.length - k;
  if (!(gl >= 1)) return null;
  const XtX = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_, b) => X.reduce((s, f) => s + f[a] * f[b], 0)));
  const inv = invertir(XtX);
  if (!inv) return null;
  const Xty = Array.from({ length: k }, (_, a) => X.reduce((s, f, r) => s + f[a] * y[r], 0));
  const beta = inv.map((f) => punto(f, Xty));
  const residuos = y.map((v, r) => v - punto(X[r], beta));
  const sse = residuos.reduce((s, e) => s + e * e, 0);
  return { beta, residuos, sse, varianza: sse / gl, inv };
}

function ajustar(datos, g) {
  const ultimo = datos[datos.length - 1].i;
  const largo = ultimo - datos[0].i + 1;
  const conTendencia = largo >= g.minTendencia;
  const armonicos = largo >= g.minCiclo ? 2 : 0;
  const fila = (i) => {
    const f = conTendencia ? [1, (i - ultimo) / largo] : [1];
    for (let h = 1; h <= armonicos; h++) {
      const w = (2 * Math.PI * h * i) / g.ciclo;
      f.push(Math.sin(w), Math.cos(w));
    }
    return f;
  };
  const mc = minimosCuadrados(datos.map((d) => fila(d.i)), datos.map((d) => d.valor));
  if (!mc) return null;

  // Persistencia: un valor sobre lo esperado suele ir seguido de otro igual. Solo pasos consecutivos.
  let num = 0;
  let den = 0;
  for (let r = 1; r < datos.length; r++) {
    if (datos[r].i - datos[r - 1].i !== 1) continue;
    num += mc.residuos[r] * mc.residuos[r - 1];
    den += mc.residuos[r - 1] ** 2;
  }
  const phi = den > 0 ? Math.min(PHI_MAX, Math.max(0, num / den)) : 0;
  return { datos, fila, mc, phi, ultimo, ultimoResiduo: mc.residuos[mc.residuos.length - 1] };
}

const proyectar = (m, h) => punto(m.fila(m.ultimo + h), m.mc.beta) + m.ultimoResiduo * m.phi ** h;

/**
 * Ancho del rango probable a cada distancia: cuánto se habría equivocado el modelo a esa misma
 * distancia en el 80 % de los casos de la historia. Nunca se angosta al alejarse.
 */
function errorPorDistancia(m, horizonte) {
  const residuos = new Map(m.datos.map((d, r) => [d.i, m.mc.residuos[r]]));
  const anchos = [];
  for (let h = 1; h <= horizonte; h++) {
    const errores = [];
    const arrastre = m.phi ** h;
    for (const [i, e] of residuos) {
      if (residuos.has(i + h)) errores.push(Math.abs(residuos.get(i + h) - arrastre * e));
    }
    errores.sort((a, b) => a - b);
    const previo = anchos[h - 2] ?? 0;
    anchos.push(errores.length >= MIN_ERRORES ? Math.max(previo, errores[Math.floor(errores.length * CONFIANZA)]) : previo);
  }
  return anchos;
}

/** Error real: se esconde el tramo final (tan largo como lo que se predice), se predice y se compara. */
function probar(datos, horizonte, g) {
  const corte = datos[datos.length - 1].i - horizonte;
  const previos = datos.filter((d) => d.i <= corte);
  const ocultos = datos.filter((d) => d.i > corte);
  if (previos.length < g.minimo || ocultos.length < horizonte / 2) return null;
  const m = ajustar(previos, g);
  if (!m) return null;
  return media(ocultos.map((d) => Math.abs(d.valor - proyectar(m, d.i - m.ultimo))));
}

/**
 * Extracción acumulada: cada paso suma su caudal y arrastra parte de los anteriores. Los pasos
 * sin caudal conservan el valor previo.
 */
function acumular(porPaso, desde, hasta, memoria, inicial) {
  const salida = new Map();
  let e = inicial;
  for (let i = desde; i <= hasta; i++) {
    if (porPaso.has(i)) e = memoria * e + (1 - memoria) * porPaso.get(i);
    salida.set(i, e);
  }
  return salida;
}

/**
 * Cuántos metros cambia el nivel por cada L/s extra, descontados la tendencia y el ciclo.
 *
 * Se ajusta sobre las diferencias entre pasos seguidos (y_t − φ·y_{t−1}, Cochrane-Orcutt): dos
 * series que cambian despacio se parecen por azar, y sin esto casi cualquier obra mostraría un
 * efecto del consumo que no existe.
 */
function estimarEfecto(modelo, caudal, g) {
  const porPaso = new Map(caudal.map((c) => [c.i, c.valor]));
  const pares = [];
  for (let r = 1; r < modelo.datos.length; r++) {
    const [a, b] = [modelo.datos[r - 1], modelo.datos[r]];
    if (b.i - a.i === 1 && porPaso.has(a.i) && porPaso.has(b.i)) pares.push([a, b]);
  }
  if (pares.length < g.minConsumo) return { motivo: 'pocos_datos' };

  const { phi } = modelo;
  const base = pares.map(([a, b]) => {
    const [fa, fb] = [modelo.fila(a.i), modelo.fila(b.i)];
    return fb.map((v, k) => v - phi * fa[k]);
  });
  const y = pares.map(([a, b]) => b.valor - phi * a.valor);
  const inicial = media(caudal.map((c) => c.valor));

  let mejor = null;
  for (const memoria of g.memorias) {
    const e = acumular(porPaso, caudal[0].i, modelo.ultimo, memoria, inicial);
    const mc = minimosCuadrados(base.map((f, r) => [...f, e.get(pares[r][1].i) - phi * e.get(pares[r][0].i)]), y);
    if (mc && (!mejor || mc.sse < mejor.mc.sse)) mejor = { mc, memoria };
  }
  if (!mejor) return { motivo: 'sin_relacion' }; // caudal constante: no hay variación de la que aprender
  const k = mejor.mc.beta.length - 1;
  const metrosPorLs = mejor.mc.beta[k];
  const t = metrosPorLs / Math.sqrt(mejor.mc.varianza * mejor.mc.inv[k][k]);
  // Extraer más tiene que bajar el agua (profundidad mayor). Lo contrario no es un efecto del consumo.
  if (!(metrosPorLs > 0) || !(t >= T_MINIMO)) return { motivo: 'sin_relacion' };
  return { metrosPorLs, memoria: mejor.memoria };
}

/** Caudal habitual de cada paso: el promedio reciente o, por hora, el de esa misma hora del día. */
function consumoHabitual(caudal, g) {
  const ultimo = caudal[caudal.length - 1].i;
  const recientes = caudal.filter((c) => c.i > ultimo - g.recientes);
  const general = media(recientes.map((c) => c.valor));
  if (g.ms !== HORA_MS) return () => general;
  const porHora = new Map();
  for (const c of recientes) porHora.set(c.i % 24, [...(porHora.get(c.i % 24) ?? []), c.valor]);
  return (i) => (porHora.has(i % 24) ? media(porHora.get(i % 24)) : general);
}

/**
 * Ajusta el modelo con las mediciones. Es la parte lenta: se hace una vez por obra y granularidad.
 *
 * @param {Array}  serieNivel   [{ fecha_medicion, nivel_freatico }]
 * @param {Array}  serieCaudal  [{ fecha_medicion, caudal }]
 * @param {'dia'|'hora'} granularidad
 * @returns {{ ok: false, vacio: boolean } | { ok: true, ... }}
 */
export function prepararModelo({ serieNivel, serieCaudal, granularidad }) {
  const g = GRANULARIDADES[granularidad];
  const todos = agrupar(serieNivel, 'nivel_freatico', g);
  if (!todos.length) return { ok: false, vacio: true };
  const enVentana = todos.filter((d) => d.i > todos[todos.length - 1].i - g.ventana);
  const nivel = sinAtipicos(enVentana);
  const largo = nivel[nivel.length - 1].i - nivel[0].i + 1;
  if (nivel.length < g.minimo || nivel.length / largo < COBERTURA_MINIMA) return { ok: false, vacio: false };
  const modelo = ajustar(nivel, g);
  if (!modelo) return { ok: false, vacio: false };

  const caudal = agrupar(serieCaudal, 'caudal', g)
    .filter((c) => c.valor >= 0 && c.i > modelo.ultimo - g.ventana && c.i <= modelo.ultimo);
  const efecto = caudal.length ? estimarEfecto(modelo, caudal, g) : { motivo: 'sin_caudal' };
  return { ok: true, g, nivel, modelo, efecto, habitual: caudal.length ? consumoHabitual(caudal, g) : null };
}

/**
 * @param {object} preparado  Lo que devuelve prepararModelo (con ok: true)
 * @param {number} horizonte  Días u horas a predecir
 * @param {number} cambio     Cambio del consumo respecto del habitual, en % (20 = 20 % más)
 */
export function predecirNivel({ g, nivel, modelo, efecto, habitual }, horizonte, cambio) {
  // Una profundidad negativa solo tiene sentido si la obra ya la ha medido (pozo surgente).
  const piso = nivel.some((d) => d.valor < 0) ? -Infinity : 0;
  const acotar = (v) => Math.max(piso, v);

  const futuros = Array.from({ length: horizonte }, (_, k) => modelo.ultimo + k + 1);
  const consumoMedio = habitual ? media(futuros.map(habitual)) : null;
  const motivo = efecto.motivo ?? (consumoMedio > 0 ? null : 'sin_caudal');

  const anchos = errorPorDistancia(modelo, horizonte);
  let extra = 0; // extracción acumulada por sobre (o bajo) la habitual, en L/s
  const prediccion = futuros.map((i, k) => {
    const valor = proyectar(modelo, k + 1);
    const error = anchos[k];
    const fila = { fecha: aFecha(i, g), normal: acotar(valor), banda: [acotar(valor - error), acotar(valor + error)] };
    if (!motivo) {
      extra = efecto.memoria * extra + (1 - efecto.memoria) * habitual(i) * (cambio / 100);
      fila.consumo = acotar(valor + efecto.metrosPorLs * extra);
    }
    return fila;
  });

  // La historia que se dibuja, con todos los pasos: uno sin medir ocupa su lugar en el eje.
  const medidos = new Map(nivel.map((d) => [d.i, d.valor]));
  const desde = Math.max(nivel[0].i, modelo.ultimo - g.historiaVisible + 1);
  const historia = Array.from({ length: modelo.ultimo - desde + 1 }, (_, k) => (
    { fecha: aFecha(desde + k, g), medido: medidos.get(desde + k) ?? null }
  ));

  return {
    historia,
    prediccion,
    errorMedio: probar(nivel, horizonte, g),
    consumo: motivo
      ? { ok: false, motivo }
      : { ok: true, habitual: consumoMedio, escenario: consumoMedio * (1 + cambio / 100), metrosPorLs: efecto.metrosPorLs },
  };
}
