// @ts-check
import { defineConfig } from 'astro/config';

import react from '@astrojs/react';

import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
  // Ruta bajo la que se publica el sitio. En Azure Static Web Apps es la raíz.
  // En la DGA el sitio va detrás de un proxy en una subruta (la fija
  // el Dockerfile). Los recursos de public/ se referencian con rutaPublica(),
  // nunca con "/..." literal, o se rompen bajo esa ruta.
  base: process.env.BASE_PATH || '/',

  // Oculta la barra de herramientas de Astro que aparece abajo al desarrollar.
  devToolbar: { enabled: false },

  integrations: [react()],

  vite: {
    plugins: [tailwindcss()],
    build: {
      rollupOptions: {
        output: {
          manualChunks: undefined,
        },
        onwarn(warning, warn) {
          // Ignorar advertencias específicas de leaflet-draw
          if (warning.code === 'MISSING_EXPORT' && warning.exporter?.includes('leaflet-draw')) {
            return;
          }
          warn(warning);
        },
      },
    },
    optimizeDeps: {
      include: ['leaflet', 'leaflet-draw'],
      esbuildOptions: {
        target: 'es2020',
      },
    },
    ssr: {
      noExternal: ['leaflet', 'leaflet-draw', 'react-leaflet-draw'],
    },
    server: {
      headers: {
        // Prevenir clickjacking
        'X-Frame-Options': 'DENY',
        // Prevenir MIME type sniffing
        'X-Content-Type-Options': 'nosniff',
        // Activar protección XSS del navegador
        'X-XSS-Protection': '1; mode=block',
        // Controlar el referrer
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        // Controlar permisos del navegador
        'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
        // Forzar HTTPS (HSTS)
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        // Prevenir políticas cross-domain
        'X-Permitted-Cross-Domain-Policies': 'none',
        // Prevenir caché de datos sensibles
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        'Pragma': 'no-cache',
        // Content Security Policy
        'Content-Security-Policy': [
          "default-src 'self'",
          // unsafe-inline y unsafe-eval necesarios para React, Leaflet y Chart.js
          "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
          "style-src 'self' 'unsafe-inline'",
          // Permitir tiles de mapas y imágenes externas
          "img-src 'self' data: https: http:",
          // Permitir conexión a la API
          // (localhost:8000 es conexion-bd, el servicio que lee la base de datos en el PC)
          "connect-src 'self' http://localhost:8000 https://backend-aguas-transparentes-e8etcvdfabf9d3aj.westus3-01.azurewebsites.net https://*.in.applicationinsights.azure.com",
          "font-src 'self' data:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "frame-ancestors 'none'"
        ].join('; ')
      }
    }
  },
});