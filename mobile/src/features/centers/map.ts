/**
 * Carte de l'écran Centres : repères (établissements, collectes), recherche
 * et page HTML de la carte (MapLibre GL, fonds OpenFreeMap, sans clé d'API).
 * La même page sert au téléphone (WebView) et au navigateur (iframe).
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import type { DonationDrive } from '@/features/donor/content'
import type { NearbyFacility } from '@/types/api'

/** Version figée de MapLibre GL et empreintes (SRI) : le navigateur refuse un fichier modifié. */
const MAPLIBRE = 'https://unpkg.com/maplibre-gl@5.24.2/dist'
const MAPLIBRE_JS_SRI = 'sha384-X6kbdejl82fAIaiA17OIV7LfhWyT6rQvwuUjE6h1+vcrMM+DMjVkzy6lgHDrNksF'
const MAPLIBRE_CSS_SRI = 'sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK'
/** Fonds de carte gratuits, sans clé (OpenFreeMap, données OpenStreetMap). */
const STYLES = {
  light: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
}

export type MarkerKind = 'blood_bank' | 'facility' | 'drive'

export interface MapMarker {
  /** « f-3 » pour un établissement, « d-2 » pour une collecte. */
  id: string
  kind: MarkerKind
  lat: number
  lon: number
  label: string
}

export interface MapData {
  markers: MapMarker[]
  user: { lat: number; lon: number } | null
  selected: string | null
  /** Repère (ou « me ») vers lequel la carte se déplace ; `seq` relance le même. */
  focus: { id: string; seq: number } | null
}

export const facilityKey = (id: number) => `f-${id}`
export const driveKey = (id: string) => `d-${id}`

/** Repères des établissements et des collectes qui ont une position. */
export function buildMarkers(facilities: readonly NearbyFacility[], drives: readonly DonationDrive[]): MapMarker[] {
  const markers: MapMarker[] = []
  for (const f of facilities) {
    if (f.latitude == null || f.longitude == null) continue
    markers.push({ id: facilityKey(f.id), kind: f.facility_type === 'blood_bank' ? 'blood_bank' : 'facility', lat: f.latitude, lon: f.longitude, label: f.name })
  }
  for (const d of drives) {
    if (d.latitude == null || d.longitude == null) continue
    markers.push({ id: driveKey(d.id), kind: 'drive', lat: d.latitude, lon: d.longitude, label: d.title })
  }
  return markers
}

/** Texte comparable : minuscules, sans accents ni espaces superflus. */
export const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** Vrai si un des textes contient la recherche (« fann » trouve « Avenue Cheikh Anta Diop, Fann »). */
export function matches(query: string, ...texts: (string | null | undefined)[]) {
  const q = normalize(query)
  if (!q) return true
  return texts.some((text) => text && normalize(text).includes(q))
}

/** Couleurs des repères : rouge pour le sang, bleu nuit pour les autres (plus clair en sombre). */
function pinColors(scheme: 'light' | 'dark', brand: string) {
  return { blood_bank: brand, facility: scheme === 'light' ? '#0F1E3D' : '#5B7BC0', drive: scheme === 'light' ? '#0F1E3D' : '#5B7BC0' }
}

/**
 * Page HTML autonome de la carte : reçoit les repères, renvoie « ready »,
 * « select » ou « error ». `bottomInset` : hauteur cachée sous la fiche, que
 * la mention des sources (obligatoire, OpenStreetMap) doit enjamber.
 */
export function mapHtml(scheme: 'light' | 'dark', brand: string, background: string, bottomInset = 0) {
  const colors = JSON.stringify(pinColors(scheme, brand))
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="${MAPLIBRE}/maplibre-gl.css" integrity="${MAPLIBRE_CSS_SRI}" crossorigin="anonymous">
<script src="${MAPLIBRE}/maplibre-gl.js" integrity="${MAPLIBRE_JS_SRI}" crossorigin="anonymous"></script>
<style>
html,body,#map{margin:0;padding:0;width:100%;height:100%;background:${background};overflow:hidden}
.pin{width:38px;height:46px;cursor:pointer}
.pin .inner{position:absolute;inset:0;transform-origin:50% 100%;transition:transform .15s ease-out}
.pin .shape{position:absolute;left:4px;top:2px;width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:2.5px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,.28)}
.pin svg{position:absolute;left:11px;top:9px;width:16px;height:16px}
.pin.sel{z-index:2}
.pin.sel .inner{transform:scale(1.25)}
.me{width:14px;height:14px;border-radius:50%;background:#2F6BFF;border:3px solid #fff;box-shadow:0 0 0 12px rgba(47,107,255,.18),0 1px 4px rgba(0,0,0,.3)}
.maplibregl-ctrl-bottom-left,.maplibregl-ctrl-bottom-right{bottom:${bottomInset}px}
.maplibregl-ctrl-attrib{font:10px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;background:rgba(255,255,255,.75)!important}
</style></head>
<body><div id="map"></div>
<script>
(function () {
  function send(message) {
    var text = JSON.stringify(message);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
    else if (window.parent !== window) window.parent.postMessage(text, '*');
  }
  if (!window.maplibregl) { send({ type: 'error' }); return; }
  var COLORS = ${colors};
  var PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
  var CAL = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 6.5h14v13H5zM5 10.5h14M9 4v4M15 4v4"/></svg>';
  var map = new maplibregl.Map({ container: 'map', style: '${STYLES[scheme]}', center: [-17.4467, 14.6928], zoom: 12, attributionControl: false, dragRotate: false, pitchWithRotate: false });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-left');
  var markers = [], me = null, fitted = false, lastFocus = -1, current = null, ready = false, moved = false;
  map.on('error', function () {});
  // Fond de carte injoignable (hors connexion) : l'application repasse en liste.
  var timeout = setTimeout(function () { if (!ready) send({ type: 'error' }); }, 20000);
  function place(data) {
    markers.forEach(function (m) { m.remove(); });
    markers = [];
    data.markers.forEach(function (m) {
      var el = document.createElement('div');
      el.className = 'pin' + (m.id === data.selected ? ' sel' : '');
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', m.label);
      // MapLibre place l'élément lui-même (transform) : le dessin et son agrandissement vont dans .inner.
      el.innerHTML = '<div class="inner"><div class="shape" style="background:' + COLORS[m.kind] + '"></div>' + (m.kind === 'drive' ? CAL : PLUS) + '</div>';
      el.addEventListener('click', function (event) { event.stopPropagation(); send({ type: 'select', id: m.id }); });
      markers.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([m.lon, m.lat]).addTo(map));
    });
    if (me) { me.remove(); me = null; }
    if (data.user) {
      var dot = document.createElement('div');
      dot.className = 'me';
      me = new maplibregl.Marker({ element: dot }).setLngLat([data.user.lon, data.user.lat]).addTo(map);
    }
    if (!fitted && data.markers.length) {
      fitted = true;
      frame(data);
    }
    if (data.focus && data.focus.seq !== lastFocus) {
      lastFocus = data.focus.seq;
      var target = data.focus.id === 'me' ? data.user : data.markers.filter(function (m) { return m.id === data.focus.id; })[0];
      // Déplacement demandé (recherche, liste, ma position) : le cadrage automatique s'arrête.
      if (target) { moved = true; map.easeTo({ center: [target.lon, target.lat], zoom: Math.max(map.getZoom(), 13), duration: 600 }); }
    }
  }
  // Premier cadrage : le centre choisi, la position du donneur et le centre le plus proche.
  function frame(data) {
      var chosen = data.markers.filter(function (m) { return m.id === data.selected; })[0] || data.markers[0];
      var nearest = data.markers.filter(function (m) { return m.kind !== 'drive'; })[0];
      var points = [chosen];
      if (data.user) points.push(data.user);
      if (nearest && nearest !== chosen) points.push(nearest);
      if (points.length === 1) map.jumpTo({ center: [chosen.lon, chosen.lat], zoom: 13.5 });
      else {
        var bounds = new maplibregl.LngLatBounds();
        points.forEach(function (p) { bounds.extend([p.lon, p.lat]); });
        map.fitBounds(bounds, { padding: { top: 120, bottom: 60, left: 60, right: 60 }, maxZoom: 14, duration: 0 });
      }
  }
  // La fiche du bas change de hauteur au chargement : tant que la carte n'a pas
  // été déplacée à la main, le cadrage suit la nouvelle taille.
  map.on('movestart', function (event) { if (event.originalEvent) moved = true; });
  window.addEventListener('resize', function () {
    if (!ready || moved || !current || !current.markers.length) return;
    map.resize();
    frame(current);
  });
  function setData(data) { current = data; if (ready) place(data); }
  map.on('load', function () { ready = true; clearTimeout(timeout); if (current) place(current); send({ type: 'ready' }); });
  window.__jd = { setData: setData };
  window.addEventListener('message', function (event) {
    try {
      var data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      if (data && data.__jdData) setData(data.__jdData);
    } catch (e) {}
  });
})();
</script></body></html>`
}
