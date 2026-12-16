# 💧 Aguas Transparentes - Frontend

Aplicación web interactiva de visualización y análisis de recursos hídricos en Chile, construida con Astro, React y Leaflet.

![Astro](https://img.shields.io/badge/Astro-5.15.1-FF5D01?style=flat&logo=astro)
![React](https://img.shields.io/badge/React-18.2-61DAFB?style=flat&logo=react)
![Leaflet](https://img.shields.io/badge/Leaflet-1.9.4-199900?style=flat&logo=leaflet)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4.1.10-38B2AC?style=flat&logo=tailwind-css)

## 📋 Descripción

**Aguas Transparentes** es un sistema de información geográfica (SIG) web que permite:

- 🗺️ Visualizar puntos de medición de recursos hídricos en un mapa interactivo
- 📊 Analizar estadísticas de caudales, niveles freáticos y alturas limnimétricas
- 🔍 Filtrar datos por región, cuenca, subcuenca, tipo de punto y rangos de caudal
- 📈 Visualizar series temporales y gráficos comparativos
- 🎯 Realizar análisis espaciales con herramientas de dibujo
- ⚖️ Comparar datos entre diferentes puntos de medición

El frontend consume una API REST que provee datos geoespaciales y estadísticos de cuencas hidrográficas y puntos de monitoreo a lo largo de Chile.

## 🚀 Quick Start

### Prerrequisitos

- **Node.js** >= 18.0.0
- **npm** >= 9.0.0

### Instalación

```bash
# 1. Clonar el repositorio
git clone <url-del-repositorio>
cd frontend-aguas

# 2. Instalar dependencias
npm install

# 3. Configurar variables de entorno
cp .env.example .env
# Edita .env y configura PUBLIC_API_URL

# 4. Iniciar servidor de desarrollo
npm run dev
```

La aplicación estará disponible en `http://localhost:4321`

## 📚 Documentación

La documentación completa del proyecto está organizada en:

- **[Arquitectura](docs/ARCHITECTURE.md)** - Estructura del proyecto, patrones de diseño y flujo de datos
- **[Configuración](docs/SETUP.md)** - Guía detallada de instalación y configuración
- **[Desarrollo](docs/DEVELOPMENT.md)** - Workflow, convenciones y guía para contribuir
- **[Componentes](docs/COMPONENTS.md)** - Catálogo de componentes y custom hooks
- **[Integración API](docs/API-INTEGRATION.md)** - Documentación de endpoints y manejo de datos
- **[Deployment](docs/DEPLOYMENT.md)** - Proceso de despliegue en Azure Static Web Apps
- **[Troubleshooting](docs/TROUBLESHOOTING.md)** - Solución de problemas comunes
- **[Diagramas](docs/DIAGRAMS/)** - Diagramas visuales de arquitectura y flujos

## 🛠️ Stack Tecnológico

### Core
- **[Astro](https://astro.build/)** (5.15.1) - Generador de sitios estáticos con arquitectura de islas
- **[React](https://react.dev/)** (18.2.0) - Biblioteca de componentes UI
- **[Leaflet](https://leafletjs.com/)** (1.9.4) - Biblioteca de mapas interactivos
- **[React Leaflet](https://react-leaflet.js.org/)** (4.2.1) - Componentes React para Leaflet

### UI & Styling
- **[Tailwind CSS](https://tailwindcss.com/)** (4.1.10) - Framework CSS utility-first
- **[Material-UI](https://mui.com/)** (7.2.0) - Componentes UI basados en Material Design

### Visualización de Datos
- **[Chart.js](https://www.chartjs.org/)** (4.5.0) - Biblioteca de gráficos
- **[Recharts](https://recharts.org/)** (3.0.0) - Componentes de gráficos para React

### Geoespacial
- **[Turf.js](https://turfjs.org/)** (7.2.0) - Análisis geoespacial
- **[Leaflet Draw](https://leaflet.github.io/Leaflet.draw/)** (1.0.4) - Herramientas de dibujo en mapas
- **[Leaflet MarkerCluster](https://github.com/Leaflet/Leaflet.markercluster)** (1.5.3) - Agrupación de marcadores

## 📦 Comandos Disponibles

```bash
# Desarrollo
npm run dev          # Inicia servidor de desarrollo (puerto 4321)

# Producción
npm run build        # Construye el proyecto para producción
npm run preview      # Previsualiza el build de producción

# Otros
npm run astro        # Ejecuta comandos de Astro CLI
```

## 🏗️ Estructura del Proyecto

```
frontend-aguas/
├── src/
│   ├── components/       # Componentes React
│   │   ├── map/          # Componentes del mapa
│   │   ├── sidebars/     # Paneles laterales
│   │   ├── charts/       # Gráficos y visualizaciones
│   │   ├── ui/           # Componentes UI reutilizables
│   │   └── ...
│   ├── contexts/         # Context API providers
│   ├── hooks/            # Custom React hooks
│   ├── services/         # Servicios (API, etc.)
│   ├── utils/            # Funciones utilitarias
│   ├── constants/        # Constantes y configuraciones
│   ├── pages/            # Páginas Astro
│   └── styles/           # Estilos globales
├── public/               # Archivos estáticos
├── docs/                 # Documentación del proyecto
└── ...
```

## 🔐 Configuración de Entorno

El proyecto requiere las siguientes variables de entorno:

```bash
# .env
PUBLIC_API_URL="https://tu-api-backend.com"
```

**Importante:** En Astro, las variables que se exponen al cliente deben tener el prefijo `PUBLIC_`.

Ver [docs/SETUP.md](docs/SETUP.md) para más detalles.

## 🌐 Deployment

El mismo código se despliega en dos lugares. Cada plataforma lee solo sus archivos.

### Duoc: Azure Static Web Apps

- Build automático desde GitHub (`.github/workflows/`)
- Headers de seguridad y CSP en `staticwebapp.config.json`
- SPA routing con fallback a index.html

Ver [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) para instrucciones detalladas.

### DGA: Kubernetes de bluex

Es el mismo patrón que los demás proyectos de la DGA: GitLab CI → Harbor → ArgoCD.

| Archivo | Qué hace |
|---|---|
| `release.ini` | Versión de la imagen (`version:X.Y.Z`). **Cambiarla es lo que dispara el pipeline** |
| `.gitlab-ci.yml` | `docker-build` (Kaniko) y `deploy-dev` (actualiza el tag en `deployment/dev/kustomization.yaml` y lo commitea con `[skip ci] DEV image update`) |
| `Dockerfile` | Build de Astro con `BASE_PATH` (la ruta del proxy), servido con nginx no-root en el puerto 8080 |
| `deployment/nginx/` | Configuración de nginx, cabeceras de seguridad y el script que escribe la URL de la API al arrancar |
| `deployment/dev/` | ConfigMap, Deployment y Service que sincroniza ArgoCD en `dga-frontend` |
| `deployment/application-dev.yaml` | Proyecto y aplicación de ArgoCD. Se aplica una vez en el clúster |
| `deployment/argocd-repo-secret.example.yaml` | Plantilla de la credencial con la que ArgoCD lee el repo. **La contraseña no se versiona**: la registra bluex en ArgoCD o se aplica desde una copia local `*.secret.yaml`, que git ignora. Ver el comentario del archivo |

**Rutas en el Apache de `sniaqa.mop.gob.cl`.**

| Qué | Ruta | Dónde se configura |
|---|---|---|
| Sitio | `/aguas-transparentes` → NodePort `32105` | `BASE_PATH` en el `Dockerfile`; `deployment/dev/service.yaml` |
| API | `/api-aguas-transparentes` | `PUBLIC_API_URL` en `deployment/dev/configmap.yaml`, sin `/api` |

Si `PUBLIC_API_URL` contiene `_PLACEHOLDER`, el contenedor **arranca igual** y deja un aviso en el log
del pod; ninguna consulta a la API funciona. Sirve para publicar el mapa antes que el backend.
`BASE_PATH`, en cambio, bloquea el build si es placeholder.

**Ruta base.** Apache publica el sitio en `https://sniaqa.mop.gob.cl<BASE_PATH>` y quita
el prefijo antes de reenviar al contenedor. Astro escribe esa ruta en cada enlace, así que los
archivos de `public/` se referencian con `rutaPublica('logos/dga.svg')` (`src/utils/rutaPublica.js`),
**nunca con `"/logos/..."` literal**. En Azure la base es `/` y no cambia nada.

**URL de la API.** No se fija al compilar la imagen. Se compila con
`https://placeholder-api-url.invalid`, y `deployment/nginx/40-api-url.sh` la reemplaza al arrancar
con `PUBLIC_API_URL` del ConfigMap. Si falta o no es `https`, el contenedor no arranca. Cambiar
la URL solo requiere editar el ConfigMap, sin reconstruir la imagen.

**CSP en tres lugares.** `staticwebapp.config.json` (Azure), `deployment/nginx/seguridad.inc.template`
(DGA) y `astro.config.mjs` (dev). Al cambiar una cabecera hay que cambiar las tres. En la DGA,
`connect-src` es `'self'` porque la API está en el mismo origen. Si la API cambia de host, se
agrega en `CSP_CONNECT_SRC` del ConfigMap.

**Dos remotos.** El job `deploy-dev` hace commit en `main` del GitLab, y ese commit no existe en
GitHub. Antes de empujar al GitLab, hay que hacer `git pull --rebase` desde ese remoto.

Para probar la imagen localmente:

```bash
podman build --build-arg BASE_PATH=/ruta-de-prueba -t aguas-transparentes-front .
podman run --rm -p 8080:8080 -e PUBLIC_API_URL=https://sniaqa.mop.gob.cl/api-de-prueba aguas-transparentes-front
# http://127.0.0.1:8080/ responde, pero los enlaces apuntan a /ruta-de-prueba/...
# Para navegar el sitio completo hace falta el proxy, o bien `BASE_PATH=/ruta-de-prueba npm run build && npm run preview`.
```

## 🔑 Características Principales

### Mapa Interactivo
- Visualización de puntos de medición con marcadores personalizados
- Agrupación automática de marcadores (clustering)
- Capas de cuencas y subcuencas con colores diferenciados
- Herramientas de dibujo para análisis espacial
- Popups informativos con datos de puntos

### Sistema de Filtros
- Filtros reactivos en cascada (Región → Cuenca → Subcuenca)
- Filtrado por rango de caudal con límites dinámicos
- Filtrado por tipo de punto (superficial/subterráneo)
- Control de límite de resultados
- Ordenamiento de resultados

### Análisis y Estadísticas
- Análisis de cuencas y subcuencas
- Gráficos de distribución de caudales
- Series temporales de mediciones
- Comparación entre puntos
- Estadísticas agregadas

### Sidebars Dinámicos
- Panel de filtros (izquierda)
- Paneles de análisis (derecha):
  - Análisis de cuenca
  - Análisis de subcuenca
  - Análisis de punto individual

## 🧩 Patrones de Diseño

- **Context API** para estado global
- **Custom Hooks** para lógica reutilizable
- **Separation of Concerns** con capas bien definidas
- **Service Layer** para abstracción de API
- **Component Composition** para UI modular

## 🔒 Seguridad

El proyecto implementa:

- Content Security Policy (CSP)
- Headers de seguridad HTTP
- Validación de variables de entorno
- Sanitización de datos de usuario
- Timeout en peticiones API
- HTTPS enforcement en producción

## 📄 Licencia

[Especificar licencia del proyecto]

## 👥 Equipo

[Información del equipo o contacto]

## 📞 Soporte

Para reportar bugs o solicitar features:
- Abrir un issue en el repositorio
- Contactar al equipo de desarrollo

---

**Documentación actualizada:** Noviembre 2025

