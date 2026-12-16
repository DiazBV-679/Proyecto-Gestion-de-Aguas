// Ruta de un archivo de public/ respetando la `base` de astro.config.mjs.
// En Azure la base es "/" y esto devuelve "/geo/x.geojson"; en la DGA el sitio
// vive bajo una subruta, p. ej. /ruta, y devuelve "/ruta/geo/x.geojson".
export const rutaPublica = (ruta) =>
  `${import.meta.env.BASE_URL.replace(/\/$/, '')}/${ruta.replace(/^\//, '')}`;
