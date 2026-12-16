# Imagen del despliegue DGA (Kubernetes de bluex). Azure Static Web Apps no la usa.

# ── Build ─────────────────────────────────────────────────────────────────────
FROM docker.io/library/node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# Ruta bajo la que el proxy de la DGA publica el sitio. Va en el build porque
# Astro la escribe en cada enlace del HTML.
ARG BASE_PATH=/aguas-transparentes
ENV BASE_PATH=${BASE_PATH}
# Mientras la ruta sea placeholder, el build falla: una imagen con la ruta
# equivocada se despliega bien y después no carga ningún recurso.
RUN case "$BASE_PATH" in *PLACEHOLDER*) \
      echo "BASE_PATH sigue siendo placeholder ($BASE_PATH): poner la ruta del proxy" >&2; exit 1 ;; \
    esac
# La URL de la API se decide al iniciar el contenedor, no acá: se compila con un
# placeholder que 40-api-url.sh reemplaza. Tiene que ser una URL https válida
# porque src/pages/index.astro la valida al compilar.
ENV PUBLIC_API_URL=https://placeholder-api-url.invalid
RUN npm run build

# ── Serve ─────────────────────────────────────────────────────────────────────
# nginx-unprivileged corre como uid 101 y escucha en 8080.
FROM docker.io/nginxinc/nginx-unprivileged:1.27-alpine
# 40-api-url.sh hace sed -i como uid 101, y sed -i necesita crear archivos
# temporales en el directorio: el directorio también tiene que ser de 101, no
# solo los archivos copiados. Se borra el contenido de ejemplo de la imagen.
USER root
RUN rm -rf /usr/share/nginx/html/* && chown 101:101 /usr/share/nginx/html
USER 101
COPY --from=build --chown=101:101 /app/dist /usr/share/nginx/html
# La imagen de nginx procesa templates/*.template con envsubst al arrancar, y
# ejecuta los scripts de /docker-entrypoint.d/ antes de levantar nginx.
COPY deployment/nginx/default.conf.template deployment/nginx/seguridad.inc.template /etc/nginx/templates/
COPY deployment/nginx/40-api-url.sh /docker-entrypoint.d/40-api-url.sh
# Orígenes extra para connect-src del CSP, separados por espacio. Vacío cuando la
# API está en el mismo origen que el sitio, como en sniaqa.mop.gob.cl.
ENV CSP_CONNECT_SRC=""
EXPOSE 8080
