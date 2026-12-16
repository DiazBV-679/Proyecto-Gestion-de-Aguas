#!/bin/sh
# Escribe la URL de la API en el build. index.astro la pasa como prop a <Mapa>,
# así que queda en index.html, no en los .js: se reemplaza en los dos.
set -eu

PLACEHOLDER="https://placeholder-api-url.invalid"
RAIZ=/usr/share/nginx/html

if [ -z "${PUBLIC_API_URL:-}" ]; then
  echo "40-api-url.sh: falta PUBLIC_API_URL (va en el ConfigMap)" >&2
  exit 1
fi

case "$PUBLIC_API_URL" in
  https://*) ;;
  *) echo "40-api-url.sh: PUBLIC_API_URL debe ser https: $PUBLIC_API_URL" >&2; exit 1 ;;
esac

# Con la ruta de la API en placeholder el sitio arranca igual: así se puede
# publicar el mapa antes que el backend. Las consultas fallan hasta que el
# ConfigMap tenga la ruta real; el aviso queda en el log del pod.
case "$PUBLIC_API_URL" in
  *_PLACEHOLDER*)
    echo "40-api-url.sh: AVISO: PUBLIC_API_URL sigue siendo placeholder ($PUBLIC_API_URL)." >&2
    echo "40-api-url.sh: AVISO: el sitio arranca, pero ninguna consulta a la API va a funcionar." >&2 ;;
esac

case "$PUBLIC_API_URL" in
  *'|'*|*'&'*|*'"'*|*"'"*|*' '*)
    echo "40-api-url.sh: PUBLIC_API_URL tiene caracteres no permitidos" >&2; exit 1 ;;
esac

# Sin barra final: los endpoints ya empiezan con /api/...
URL="${PUBLIC_API_URL%/}"

find "$RAIZ" -type f \( -name '*.html' -o -name '*.js' \) \
  -exec sed -i "s|$PLACEHOLDER|$URL|g" {} +

if grep -rqF "$PLACEHOLDER" "$RAIZ"; then
  echo "40-api-url.sh: quedó el placeholder sin reemplazar" >&2
  exit 1
fi

echo "40-api-url.sh: API en $URL"
