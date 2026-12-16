import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import { Popup, useMap } from 'react-leaflet';
import 'leaflet';
import 'leaflet.markercluster';
import { MAP_CONFIG } from '../../constants/mapConfig.js';
import { createDropIcon, getMarkerColor, createClusterIcon, isValidCoordinate, getSidebarOcclusion } from '../../utils/mapUtils.js';
import { PopupPunto } from '../Popups/PopupPunto.jsx';

const OPCIONES_CLUSTER = {
  chunkedLoading: true,
  spiderfyOnEveryZoom: false,
  showCoverageOnHover: false,
  iconCreateFunction: createClusterIcon,
  maxClusterRadius: 80,
  disableClusteringAtZoom: 18,
  animate: true,
  animateAddingMarkers: true,
  spiderfyDistanceMultiplier: 1.5,
  polygonOptions: {
    fillColor: '#2E7BCC',
    color: '#2E7BCC',
    weight: 2,
    opacity: 0.5,
    fillOpacity: 0.2
  }
};

/**
 * Dibuja las obras del mapa.
 *
 * Los marcadores son objetos de Leaflet creados directamente, no un <Marker>
 * de React con su <Popup> por obra. Con 9.000 obras (el filtro "Naturaleza de
 * la obra" sin más filtros) eso eran 9.000 componentes y 9.000 popups de
 * Leaflet que se destruían y se volvían a crear en cada consulta. Medido en
 * Firefox con 9.000 obras sintéticas y agrupación: carga en ~0,4 s contra
 * ~0,7 s, y la página se congela ~0,3 s contra ~0,5 s. Ahora hay un solo
 * popup, el de la obra que se apretó.
 */
export const MarkerLayer = React.memo(({
  puntos,
  agrupar,
  handleShowSidebarCuencas,
  handleShowSidebarSubcuencas,
  handleShowSidebarShac,
  handleShowSidebarPunto,
  sidebarPuntoAbierto,
  apiService
}) => {
  const map = useMap();
  const [seleccionado, setSeleccionado] = useState(null);

  // Si el panel de la obra ya está abierto, apretar otra obra cambia su contenido
  // sin pasar por "Analizar Punto". Se lee desde un ref para no reconstruir los
  // marcadores cada vez que el panel se abre o se cierra.
  const panelPuntoRef = useRef({ abierto: false, abrir: null });
  panelPuntoRef.current = { abierto: sidebarPuntoAbierto, abrir: handleShowSidebarPunto };

  useEffect(() => {
    const L = window.L;
    if (!L) return undefined;

    const marcadores = [];
    for (const punto of puntos) {
      if (!isValidCoordinate(punto)) continue;
      const icono = createDropIcon(getMarkerColor(punto));
      // Si no se pudo crear el icono (Leaflet no está disponible), no dibujar
      if (!icono) continue;
      const marcador = L.marker([punto.lat, punto.lon], { icon: icono });
      marcador.on('click', () => {
        setSeleccionado(punto);
        const { abierto, abrir } = panelPuntoRef.current;
        if (abierto) abrir?.(punto);
      });
      marcadores.push(marcador);
    }

    const capa = agrupar ? L.markerClusterGroup(OPCIONES_CLUSTER) : L.layerGroup();
    if (capa.addLayers) capa.addLayers(marcadores);
    else marcadores.forEach(m => capa.addLayer(m));
    map.addLayer(capa);

    // Refresca los clusters después de un zoom automático
    let temporizador;
    const refrescar = (espera) => () => {
      clearTimeout(temporizador);
      temporizador = setTimeout(() => capa.refreshClusters?.(), espera);
    };
    const alTerminarZoom = refrescar(100);
    const alTerminarMovimiento = refrescar(50);
    if (agrupar) {
      map.on('zoomend', alTerminarZoom);
      map.on('moveend', alTerminarMovimiento);
    }

    return () => {
      clearTimeout(temporizador);
      map.off('zoomend', alTerminarZoom);
      map.off('moveend', alTerminarMovimiento);
      map.removeLayer(capa);
    };
  }, [map, puntos, agrupar]);

  // Un punto que ya no está en el mapa no puede seguir con su popup abierto.
  useEffect(() => { setSeleccionado(null); }, [puntos]);

  const eventosPopup = useMemo(() => ({
    // Solo se limpia si el cerrado sigue siendo el seleccionado: al apretar
    // otra obra, React desmonta el popup anterior después de elegir la nueva.
    remove: () => setSeleccionado(actual => (actual === seleccionado ? null : actual))
  }), [seleccionado]);

  // Centrado del punto al abrir su popup.
  //
  // Solo se centra al apretar un punto: fuera de eso el mapa queda libre.
  // El centro se calcula sobre el área visible del mapa, descontando las
  // sidebars abiertas, para que el punto no quede tapado por ellas.
  useEffect(() => {
    const panForPopup = (latlng, container) => {
      const mapContainer = map.getContainer();
      const { left, right } = getSidebarOcclusion(mapContainer);

      const anchoMapa = mapContainer.clientWidth;
      const centroContenedorX = anchoMapa / 2;
      const centroVisibleX = (left + (anchoMapa - right)) / 2;

      const h = container.offsetHeight;
      const zoom = map.getZoom();
      const markerPx = map.project(latlng, zoom);
      const adjustedPx = markerPx.subtract([centroVisibleX - centroContenedorX, h / 2]);
      map.panTo(map.unproject(adjustedPx, zoom));
    };

    const onPopupOpen = (e) => {
      const latlng = e.popup?.getLatLng?.();
      if (!latlng) return;
      const container = e.popup._container;
      if (!container) return;

      panForPopup(latlng, container);

      // El popup carga su contenido async y crece: se reajusta mientras eso pasa.
      let timeout;
      const observer = new ResizeObserver(() => {
        clearTimeout(timeout);
        timeout = setTimeout(() => panForPopup(latlng, container), 80);
      });
      observer.observe(container);

      const detener = () => {
        observer.disconnect();
        clearTimeout(timeout);
      };

      // En cuanto el usuario mueve el mapa, deja de reajustarse:
      // el centrado no debe pelear contra el arrastre.
      map.once('dragstart', detener);
      map.once('zoomstart', detener);
      map.once('popupclose', detener);
    };

    map.on('popupopen', onPopupOpen);
    return () => map.off('popupopen', onPopupOpen);
  }, [map]);

  // Al abrir un panel de detalle (obra, cuenca, subcuenca o SHAC) se retira el de filtros y
  // el panel derecho tapa parte del mapa: se corre el mapa para que la obra y su popup queden
  // en el centro del espacio libre. El panel se monta con retraso (carga diferida y animación),
  // así que se espera a que exista y se mide su ancho final, no el de la animación.
  const centrarTrasPanel = useCallback((latlng) => {
    let intentos = 0;
    const probar = () => {
      const panel = document.querySelector('[data-sidebar="right"]');
      if (!panel) {
        if (++intentos < 15) setTimeout(probar, 100);
        return;
      }
      const anchoMapa = map.getContainer().clientWidth;
      const ancho = panel.offsetWidth;
      // En móvil el panel ocupa toda la pantalla: no hay espacio libre que centrar.
      if (!ancho || ancho >= anchoMapa * 0.9) return;
      const zoom = map.getZoom();
      // El popup sube desde la obra: se centra el conjunto obra + popup, no solo la obra.
      const alto = document.querySelector('.leaflet-popup')?.offsetHeight ?? 0;
      const px = map.project(latlng, zoom).subtract([-ancho / 2, alto / 2]);
      map.panTo(map.unproject(px, zoom), { animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches });
    };
    setTimeout(probar, 150);
  }, [map]);

  const conCentrado = useCallback((abrir) => (...args) => {
    abrir(...args);
    if (seleccionado) centrarTrasPanel([seleccionado.lat, seleccionado.lon]);
  }, [seleccionado, centrarTrasPanel]);

  if (!seleccionado) return null;

  return (
    <Popup
      key={`${seleccionado.utm_norte}-${seleccionado.utm_este}`}
      position={[seleccionado.lat, seleccionado.lon]}
      offset={MAP_CONFIG.ICON_CONFIG.POPUP_ANCHOR}
      autoPan={false}
      eventHandlers={eventosPopup}
    >
      <PopupPunto
        punto={seleccionado}
        handleShowSidebarCuencas={conCentrado(handleShowSidebarCuencas)}
        handleShowSidebarSubcuencas={conCentrado(handleShowSidebarSubcuencas)}
        handleShowSidebarShac={conCentrado(handleShowSidebarShac)}
        handleShowSidebarPunto={conCentrado(handleShowSidebarPunto)}
        apiService={apiService}
      />
    </Popup>
  );
});

MarkerLayer.displayName = 'MarkerLayer';
