export const mesesMEE = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const dias = [31,28,31,30,31,30,31,31,30,31,30,31];
export function revisarDeclaracion(d) {
  const q = mesesMEE.map(m => d.mensual_origen?.[m]);
  const v = d.volumen_origen;
  const validos = q.filter(x => Number.isFinite(x) && x >= 0);
  const info = {q, n: validos.length, constante: validos.length === 12 && new Set(q).size === 1};
  if (!Number.isFinite(v) || v < 0 || validos.length !== 12)
    return {...info, estado:'No comparable'};
  const estimado = q.reduce((a,x,i)=>a+x*dias[i],0)*86.4;
  const diferencia = Math.abs(estimado-v);
  const margen = 16*Number.EPSILON*Math.max(estimado,v);
  const estado = v === 0 && estimado === 0 ? 'Ambos en cero' :
    diferencia <= margen ? 'Coincidente' : diferencia <= 0.5+margen ? 'Diferencia menor' : 'Requiere revisión';
  return {...info,estimado,diferencia,estado};
}

export function prepararAnios(filas) {
  const mapa = new Map();
  for (const r of filas ?? []) {
    const a = Number(r.anio);
    if (Number.isInteger(a) && a>=1000 && a<=9999) mapa.set(a,r);
  }
  if (!mapa.size) return [];
  const primero = Math.min(...mapa.keys());
  const ultimo = Math.max(...mapa.keys());
  return Array.from({length:ultimo-primero+1},(_,i)=>{
    const año=primero+i;
    const r=mapa.get(año);
    const diasAño=new Date(Date.UTC(año,1,29)).getUTCMonth()===1 ? 366 : 365;
    const n=r ? r.dias_con_lectura : 0;
    const ini=r?.fecha_inicial?.slice(0,10), fin=r?.fecha_final?.slice(0,10);
    const fecha=s=>s.split('-').reverse().slice(0,2).join('/');
    const completo=ini===año+'-01-01' && fin===año+'-12-31';
    return { año, extraccion:r?.extraccion_litros ?? null, motivo:r?.motivo_sin_dato ?? 'sin_lectura',
      totalizadorInicial:r?.totalizador_inicial, totalizadorFinal:r?.totalizador_final,
      periodo:ini&&fin ? fecha(ini)+' – '+fecha(fin) : '—',
      dias:n??null, cobertura:n==null?'—':(100*n/diasAño).toLocaleString('es-CL',{maximumFractionDigits:2})+' %',
      estado:!r||n===0?'Sin lecturas':n===1?'Lectura única':!ini||!fin?'Sin fechas':completo?'Extremos del año':'Parcial'
    };
  });
}

// Referencia de la versión consultada. No reconstruye autorizaciones históricas.
export function referenciaMEE(declaraciones) {
  if (!Array.isArray(declaraciones) || declaraciones.length !== 1) return null;
  const d = declaraciones[0];
  if (Number.isFinite(d.volumen_m3) && d.volumen_m3 > 0)
    return { m3:d.volumen_m3, simulada:false };
  if (d.volumen_m3 != null || !(d.volumen_origen > 0)) return null;
  const a = revisarDeclaracion(d);
  if (!['Coincidente','Diferencia menor'].includes(a.estado)) return null;
  return { m3:d.volumen_origen, simulada:true };
}

export function compararMEE(filas, referencia) {
  if (!referencia || !Number.isFinite(referencia.m3) || referencia.m3 <= 0) return [];
  return filas.filter(f=>f.estado==='Extremos del año' && f.dias>=2 &&
    Number.isFinite(f.extraccion) && f.extraccion>0 && f.totalizadorFinal>f.totalizadorInicial &&
    Number.isFinite(f.totalizadorFinal) && Number.isFinite(f.totalizadorInicial))
    .map(f=>({...f, observado:f.extraccion/1000, porcentaje:100*(f.extraccion/1000)/referencia.m3}));
}
