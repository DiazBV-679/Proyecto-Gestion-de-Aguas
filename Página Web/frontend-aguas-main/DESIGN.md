---
name: Aguas Transparentes
description: "Visualizador público de extracciones efectivas de agua en Chile, con la DGA. Atlas consultable: el mapa manda, los paneles son láminas de datos sobrias."
colors:
  cian-institucional: "#0e7490"
  cian-vivo: "#0891b2"
  cian-profundo: "#164e63"
  cian-bruma: "#ecfeff"
  extraccion-superficial: "#FF5722"
  extraccion-subterranea: "#2E7BCC"
  extraccion-superficial-texto: "#c2410c"
  extraccion-subterranea-texto: "#1d5fa8"
  serie-azul: "#2a78d6"
  serie-azul-activo: "#256abf"
  serie-azul-claro: "#86b6ef"
  serie-azul-oscuro: "#184f95"
  derechos-medido: "#1baf7a"
  derechos-autorizado: "#6250d6"
  accion-consulta: "#15803d"
  accion-consulta-hover: "#166534"
  superficie-panel: "#ffffff"
  superficie-grafico: "#fcfcfb"
  tinta: "#111827"
  tinta-grafico: "#0b0b0b"
  tinta-secundaria: "#52514e"
  tinta-atenuada: "#6b6a64"
  gris-borde: "#d1d5db"
  gris-linea: "#e5e7eb"
  gris-fondo: "#f3f4f6"
  error: "#dc2626"
  error-fondo: "#fee2e2"
typography:
  titulo-marca:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.25
  titulo-panel:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.4
  titulo-seccion:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
  cuerpo:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  etiqueta:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
  cifra:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.2
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
components:
  barra-encabezado:
    backgroundColor: "{colors.cian-institucional}"
    textColor: "#ffffff"
    height: "64px"
    padding: "0 24px"
  boton-consulta:
    backgroundColor: "{colors.accion-consulta}"
    textColor: "#ffffff"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
  boton-consulta-hover:
    backgroundColor: "{colors.accion-consulta-hover}"
  boton-filtros-movil:
    backgroundColor: "{colors.cian-institucional}"
    textColor: "#ffffff"
    rounded: "{rounded.full}"
    padding: "8px 16px"
    height: "44px"
  chip-rango:
    backgroundColor: "#ffffff"
    textColor: "{colors.tinta-secundaria}"
    rounded: "{rounded.full}"
    padding: "0 12px"
    height: "36px"
  chip-rango-activo:
    backgroundColor: "{colors.serie-azul-activo}"
    textColor: "#ffffff"
  tarjeta-grafico:
    backgroundColor: "{colors.superficie-grafico}"
    textColor: "{colors.tinta-grafico}"
    rounded: "{rounded.lg}"
    padding: "12px"
  campo:
    backgroundColor: "{colors.superficie-panel}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.sm}"
    padding: "8px"
    height: "40px"
---

# Design System: Aguas Transparentes

## Overview

**Creative North Star: "El Atlas Hidrográfico"**

Un atlas oficial que se puede consultar. El mapa ocupa el protagonismo y todo lo demás —filtros, paneles de análisis, gráficos— son láminas de datos que se abren sobre él: sobrias, exactas y siempre con el dato detrás. La voz es institucional y calma (la de la DGA con Duoc UC); el dato es el protagonista y la interfaz no compite con él. Es una herramienta de consulta, no una página de presentación.

La densidad es media. Los paneles laterales llevan mucha información en pocas líneas (cifras, etiquetas, gráficos), así que el sistema se apoya en jerarquía por peso y tamaño, bordes finos y mucho texto en gris neutro, y reserva el color para lo que significa algo: el tipo de obra, la familia de datos (extracción o derechos) y el estado de una acción. El color por sección es una decisión confirmada: cada área de análisis puede llevar su propio tono, siempre acompañado de rótulo textual.

**Key Characteristics:**
- El mapa manda; los paneles se superponen al borde, nunca lo reemplazan en pantallas anchas.
- Cian institucional como identidad y acento de acciones; neutros fríos para todo lo demás.
- Color con significado: naranja/azul por tipo de obra, azul/aqua/violeta por familia de datos.
- Sobrio y preciso: radios medianos, bordes finos, sombras solo en lo que flota.
- Primero móvil para el público general: mapa a la vista al abrir y controles táctiles de 44 px.
- Accesible por diseño (WCAG 2.1 AA): foco visible, vista de tabla de cada gráfico, nada se comunica solo con color.

## Colors

Una paleta de identidad cian sobre neutros grises, con colores de datos de uso estricto. El sistema viene de las clases por defecto de Tailwind v4; los valores en hex son las aproximaciones normativas de esas clases.

### Primary
- **Cian Institucional** (#0e7490, `cyan-700`): encabezado (degradado vertical de `cyan-700` a `cyan-900`), botón "Filtros" en móvil, estado seleccionado de los interruptores de tipo de extracción y enlaces de acción.
- **Cian Vivo** (#0891b2, `cyan-600`): pista del interruptor activo, bordes de foco y énfasis secundarios.
- **Cian Profundo** (#164e63, `cyan-900`): texto de rótulos sobre fondos cian muy claros y base del degradado del encabezado.
- **Cian Bruma** (#ecfeff, `cyan-50`): fondos de bloques de ayuda y del selector de tipo de extracción.

### Secondary
- **Naranja Superficial** (#FF5722): marcador, etiqueta y serie de la *extracción superficial* (altura limnimétrica).
- **Azul Subterráneo** (#2E7BCC): marcador y serie de la *extracción subterránea* (nivel freático).
- En texto y botones se usan variantes más oscuras (#c2410c y #1d5fa8), porque el color del marcador no alcanza 4,5:1 sobre blanco.

### Tertiary (colores de datos de los gráficos, una familia por tema)
- **Familia extracción:** azul de serie (#2a78d6) con tres pasos para mínimo (#86b6ef), promedio (#2a78d6) y máximo (#184f95). El estado activo de un chip usa #256abf (blanco sobre él: 5,39:1).
- **Familia derechos:** aqua (#1baf7a) para lo medido y violeta (#6250d6) para lo autorizado o permitido. El aqua queda bajo 3:1 sobre la superficie, por eso cada gráfico ofrece vista de tabla y leyenda visible.

### Neutral
- **Blanco Panel** (#ffffff): superficie de paneles, modales y campos.
- **Papel de Gráfico** (#fcfcfb): superficie de las tarjetas de gráfico.
- **Tinta** (#111827 `gray-900`; #0b0b0b dentro de gráficos): texto principal. **Tinta Secundaria** (#52514e, 7,7:1) y **Tinta Atenuada** (#6b6a64, 5,3:1) para notas y ejes.
- **Gris de Borde** (#d1d5db), **Gris de Línea** (#e5e7eb) y **Gris de Fondo** (#f3f4f6): bordes, separadores y fondos de apoyo.
- **Verde Consulta** (#15803d `green-700`, hover #166534): acción principal "Consultar Obra de captación".
- **Rojo de Error** (#dc2626): avisos de error.

### Named Rules
**The Color-Means-Something Rule.** Un color se usa solo si dice algo: tipo de obra, familia de datos, estado de una acción o identidad institucional. Nunca por decoración, y nunca como único canal: siempre con rótulo, leyenda o forma.

**The Two Families Rule.** Extracción vive en azul (y naranja solo para la altura limnimétrica); derechos vive en aqua y violeta. Una familia no toma prestados los colores de la otra.

**The Text-Never-Wears-Series-Color Rule.** El texto va en tinta; la identidad de una serie la da la marca de color junto a él.

## Typography

**Display Font:** pila de sistema (Tailwind: `ui-sans-serif, system-ui, sans-serif`)
**Body Font:** la misma pila
**Label/Mono Font:** la misma pila, con `tabular-nums` solo en tablas y columnas de cifras.

**Character:** una sola sans de sistema, sin fuentes web: carga instantánea, legible en cualquier dispositivo y sin deriva. La jerarquía sale del peso y del tamaño, no de la familia.

### Hierarchy
- **Título de marca** (700, 1,25rem, 1,25): "Aguas Transparentes" en el encabezado; con subtítulo de 0,75rem en cian claro.
- **Título de panel** (700, 1,25rem, 1,4): "Análisis del punto", "Filtros".
- **Título de sección** (600, 0,875rem, 1,4): títulos de tarjeta y de bloque.
- **Cuerpo** (400, 0,875rem, 1,5): texto de los paneles; medida corta por ser columnas angostas.
- **Etiqueta** (500, 0,75rem, 1,4): rótulos, notas, ejes. **0,75rem (12 px) es el mínimo** del sistema.
- **Cifra** (700, 1,5rem, 1,2): valores de las cajas de estadísticas, en proporcionales.

### Named Rules
**The Twelve-Pixel Floor Rule.** Ningún texto informativo baja de 12 px, tampoco en móvil. Los campos de formulario usan 16 px en móvil para evitar el zoom automático de iOS.

## Layout

El mapa llena el viewport bajo un encabezado de 4 rem (`--header-h`) y mide su alto con `dvh`. Los paneles se superponen: el de filtros a la izquierda (24 rem desde `sm`) y los de análisis a la derecha (24 rem en `md`, 32 rem en `lg`, 45 rem en `xl`). Bajo `sm` (640 px) cualquier panel ocupa la pantalla completa y **el panel de filtros arranca cerrado** para que el mapa sea lo primero que se ve; el botón "Filtros" (píldora de 44 px con etiqueta) lo abre.

Ritmo en múltiplos de 4 px (escala Tailwind), con 16 px como paso habitual entre bloques y 24 px en los paneles anchos. Breakpoints en uso: `sm` 640, `md` 768, `lg` 1024, `xl` 1280, más una consulta de alto bajo (`max-height: 560px`) para el celular horizontal, donde los controles del mapa se compactan.

## Elevation & Depth

Sistema híbrido: las superficies del contenido son planas, separadas por bordes de 1 px; la sombra aparece solo en lo que flota sobre el mapa o sobre otro panel. Los paneles laterales llevan sombra media; los modales, sombra grande sobre un velo negro al 50 %.

### Shadow Vocabulary
- **Flotante sobre el mapa** (`shadow-md`: `0 4px 6px -1px rgb(0 0 0 / .1)`): paneles laterales, popups y controles del mapa.
- **Menú y selector** (`shadow-lg`): menú de vista del mapa, botón "Filtros" en móvil.
- **Modal** (`shadow-xl` / `shadow-2xl`): diálogos de descarga, detalles y gráfico ampliado.

### Named Rules
**The Flat-Unless-Floating Rule.** Una superficie tiene sombra únicamente si cubre parte del mapa o de otro panel. Las tarjetas dentro de un panel usan borde, no sombra.

## Shapes

Radios medianos y sin extremos: 4 px en campos y botones de formulario, 6 px en controles agrupados, 8 px en tarjetas y paneles, y píldora completa en chips de rango y en el botón "Filtros" de móvil. Bordes de 1 px en gris; el foco se dibuja con un anillo de 2 px en cian o azul según el contexto. Los marcadores del mapa son gotas con el color del tipo de obra.

## Components

Sobrios y precisos: cada componente dice lo suyo y no más.

### Buttons
- **Shape:** esquinas de 4 px (acciones de formulario); píldora completa para el botón "Filtros" en móvil.
- **Primario de consulta:** verde (#15803d) con texto blanco y relleno 8 × 16 px; hover verde oscuro (#166534); deshabilitado en gris (#d1d5db).
- **Cian:** botón "Filtros" en móvil y acciones de panel en cian institucional.
- **Hover / Focus:** anillo de 2 px visible al navegar con teclado; transición de color corta.
- **Táctil:** 44 px de alto con puntero grueso.

### Chips
- **Rango de fechas:** píldora de 36 px de alto (44 px en táctil), fondo blanco, borde gris y texto secundario; activo en azul #256abf con texto blanco. Se acompaña de selectores "Desde / Hasta" por año.

### Cards / Containers
- **Tarjeta de gráfico:** fondo papel (#fcfcfb), borde gris de línea, radio de 8 px y relleno de 12 px. Cabecera con una marca de color de la familia junto al título y acciones de ampliar, tabla y CSV a la derecha.
- **Cajas de estadística:** fondo en tono 50 y cifra en tono 800/900 del color de su sección (azul, verde, amarillo, rojo, violeta), con rótulo en 12 px.

### Inputs / Fields
- **Style:** fondo blanco, borde gris de 1 px, radio de 4 px, relleno de 8 px.
- **Focus:** borde cian y anillo de 2 px.
- **Interruptor:** checkbox nativo con `role="switch"`, pista gris y cian al activarse, pulgar blanco.

### Navigation
- **Encabezado:** barra de 64 px con degradado vertical cian 700 → 900, título a la izquierda y logos institucionales a la derecha (DGA sobre placa blanca; Duoc UC desde `sm`). Sin animaciones.
- **Móvil:** solo logo de la DGA; el resto de la institucionalidad queda en el texto de Información.

### Diálogos y paneles (componente distintivo)
Los diálogos (descarga, detalles, gráfico ampliado) comparten un mismo comportamiento: el foco entra al diálogo y vuelve a quien lo abrió, Escape cierra, Tab no se escapa y el scroll de la página se bloquea. Los paneles laterales llevan región con nombre y reciben el foco al abrirse.

## Do's and Don'ts

### Do:
- **Do** dejar el mapa visible al abrir en móvil; los filtros se abren a pedido.
- **Do** usar cian institucional (#0e7490) para identidad y acciones, y neutros grises para el resto.
- **Do** acompañar cada color de datos con rótulo, leyenda o forma (la leyenda de un gráfico hasta puede ocultar series).
- **Do** ofrecer vista de tabla y descarga CSV en todo gráfico: el dato exacto siempre alcanzable.
- **Do** mantener 12 px como mínimo de texto y 44 px como objetivo táctil.
- **Do** usar la variante oscura del color de obra (#c2410c, #1d5fa8) cuando el color acompaña texto o fondo de botón.
- **Do** filtrar a la ventana de fechas antes de reducir los puntos de un gráfico.

### Don't:
- **Don't** usar el color como único canal de información.
- **Don't** mezclar familias: extracción en azul, derechos en aqua/violeta; no al revés.
- **Don't** dibujar acentos de borde lateral de color en tarjetas, popups o avisos: la identidad de familia va como marca junto al título.
- **Don't** poner texto sobre fondos de color si no alcanza 4,5:1 (el verde de consulta usa `green-700` por eso: blanco sobre él da 5,0:1).
- **Don't** extender el texto con degradado animado de `.cuenca-analizar` / `.subcuenca-analizar`: es heredado, sin criterio de sistema.
- **Don't** agregar fuentes web ni librerías de componentes pesadas: el sistema es Tailwind más la sans de sistema, y el JavaScript inicial debe seguir liviano.
- **Don't** mostrar un año sin dato, una coordenada inválida o una base que despierta como si fueran "cero": se explican.
