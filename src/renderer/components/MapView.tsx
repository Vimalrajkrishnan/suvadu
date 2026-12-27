import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import countriesAtlas from 'world-atlas/countries-110m.json';
import {
  Flame,
  Globe,
  Layers,
  MapPin,
  Maximize2,
  Search,
  Star,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { FaceOverlay, PersonSummary, PhotoRecord } from '../../shared/types';
import { formatDateShort, hasValidGps, thumbUrl } from '../utils';

interface MapViewProps {
  photos: PhotoRecord[];
  facesByPhoto: Record<string, FaceOverlay[]>;
  people: PersonSummary[];
  initialFocus?: { lat: number; lng: number; zoom?: number } | null;
  onOpenPhoto: (photoId: string, contextPhotos: PhotoRecord[]) => void;
}

interface ClusterGroup {
  id: string;
  lat: number;
  lng: number;
  photos: (PhotoRecord & { latitude: number; longitude: number })[];
}

// Precompute 256-entry smooth color LUT: transparent -> amber -> orange -> red -> gold
function buildHeatColorLut(): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0.0, 'rgba(30, 64, 175, 0)');
  grad.addColorStop(0.18, 'rgba(245, 158, 11, 0.42)');
  grad.addColorStop(0.45, 'rgba(249, 115, 22, 0.72)');
  grad.addColorStop(0.72, 'rgba(239, 68, 68, 0.88)');
  grad.addColorStop(1.0, 'rgba(254, 240, 138, 0.98)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 1);
  return ctx.getImageData(0, 0, 256, 1).data;
}

// Fast screen-space grid clustering (handles thousands of photos effortlessly)
function clusterPhotos(
  map: L.Map,
  points: (PhotoRecord & { latitude: number; longitude: number })[],
  cellSize = 46
): ClusterGroup[] {
  const buckets = new Map<
    string,
    { sumLat: number; sumLng: number; photos: (PhotoRecord & { latitude: number; longitude: number })[] }
  >();

  for (const p of points) {
    const pt = map.latLngToContainerPoint([p.latitude, p.longitude]);
    const key = `${Math.floor(pt.x / cellSize)}:${Math.floor(pt.y / cellSize)}`;
    let b = buckets.get(key);
    if (!b) {
      b = { sumLat: 0, sumLng: 0, photos: [] };
      buckets.set(key, b);
    }
    b.sumLat += p.latitude;
    b.sumLng += p.longitude;
    b.photos.push(p);
  }

  const out: ClusterGroup[] = [];
  for (const [key, b] of buckets.entries()) {
    const n = b.photos.length;
    out.push({
      id: key,
      lat: b.sumLat / n,
      lng: b.sumLng / n,
      photos: b.photos.sort((a, b2) => b2.dateTaken - a.dateTaken),
    });
  }
  return out;
}

function escapeAttr(text: string): string {
  return text.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c)
  );
}

export const MapView: React.FC<MapViewProps> = ({
  photos,
  facesByPhoto,
  people,
  initialFocus = null,
  onOpenPhoto,
}) => {
  const mapHostRef = useRef<HTMLDivElement | null>(null);
  const heatCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const vectorLayerRef = useRef<L.GeoJSON | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const heatLutRef = useRef<Uint8ClampedArray | null>(null);
  const didInitialFitRef = useRef(false);

  // Controls
  const [onlineTiles, setOnlineTiles] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showPins, setShowPins] = useState(true);
  const [heatRadius, setHeatRadius] = useState(28);
  const [starredOnly, setStarredOnly] = useState(false);
  const [personFilter, setPersonFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCluster, setSelectedCluster] = useState<ClusterGroup | null>(null);
  const [mapVersion, setMapVersion] = useState(0); // bumps on moveend/zoomend/resize

  // All valid geotagged photos (filters out Null Island 0,0)
  const allGeoPhotos = useMemo(() => photos.filter(hasValidGps), [photos]);
  const skippedZeroCount = useMemo(
    () =>
      photos.filter(
        (p) =>
          typeof p.latitude === 'number' &&
          typeof p.longitude === 'number' &&
          Math.abs(p.latitude) < 0.001 &&
          Math.abs(p.longitude) < 0.001
      ).length,
    [photos]
  );

  // Filtered geotagged photos
  const visibleGeo = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allGeoPhotos.filter((p) => {
      if (starredOnly && !p.isFavorite) return false;
      if (personFilter) {
        const pf = facesByPhoto[p.id];
        if (!pf || !pf.some((f) => f.personId === personFilter)) return false;
      }
      if (q) {
        const hit =
          p.fileName.toLowerCase().includes(q) ||
          p.folderPath.toLowerCase().includes(q) ||
          (p.cameraModel && p.cameraModel.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [allGeoPhotos, facesByPhoto, starredOnly, personFilter, searchQuery]);

  // Keep latest data readable from Leaflet event callbacks
  const visibleGeoRef = useRef(visibleGeo);
  visibleGeoRef.current = visibleGeo;

  // Initialize Leaflet map once
  useEffect(() => {
    const host = mapHostRef.current;
    if (!host || mapRef.current) return;

    const map = L.map(host, {
      center: [20, 0],
      zoom: 2,
      minZoom: 2,
      maxZoom: 18,
      worldCopyJump: true,
      preferCanvas: true,
      zoomControl: true,
      attributionControl: true,
    });

    // Offline bundled vector world countries layer (zero network requests!)
    const topology = countriesAtlas as unknown as Topology<{
      countries: GeometryCollection;
    }>;
    const countriesGeo = feature(topology, topology.objects.countries);

    const vectorLayer = L.geoJSON(countriesGeo as unknown as GeoJSON.GeoJsonObject, {
      interactive: false,
      style: {
        fillColor: '#1c212b',
        fillOpacity: 1,
        color: '#334155',
        weight: 0.75,
      },
    }).addTo(map);

    map.attributionControl.addAttribution('Offline Atlas: Natural Earth');

    // Optional online OpenStreetMap street tiles (free, zero API key required)
    const tileLayer = L.tileLayer(
      'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
      }
    );

    // Custom pane between vector/tiles (<=400) and cluster markers (600)
    // so cluster numbers always render crisp ABOVE the glowing heatmap!
    const heatPane = map.createPane('suvaduHeatmap');
    heatPane.style.zIndex = '450';
    heatPane.style.pointerEvents = 'none';
    const heatCanvas = document.createElement('canvas');
    heatCanvas.style.position = 'absolute';
    heatCanvas.style.pointerEvents = 'none';
    heatPane.appendChild(heatCanvas);
    heatCanvasRef.current = heatCanvas;

    const markersLayer = L.layerGroup().addTo(map);

    mapRef.current = map;
    vectorLayerRef.current = vectorLayer;
    tileLayerRef.current = tileLayer;
    markersLayerRef.current = markersLayer;

    const bump = () => setMapVersion((v) => v + 1);
    map.on('moveend zoomend resize', bump);
    map.on('click', () => setSelectedCluster(null));

    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
      bump();
    });
    ro.observe(host);

    return () => {
      ro.disconnect();
      map.off('moveend zoomend resize', bump);
      map.remove();
      mapRef.current = null;
      vectorLayerRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
      heatCanvasRef.current = null;
    };
  }, []);

  // Auto-fit once to user's geotagged photos (or jump straight to focused photo coordinate)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (initialFocus) {
      didInitialFitRef.current = true;
      map.setView([initialFocus.lat, initialFocus.lng], initialFocus.zoom ?? 13, {
        animate: false,
      });
      return;
    }
    if (didInitialFitRef.current || allGeoPhotos.length === 0) return;
    didInitialFitRef.current = true;
    const bounds = L.latLngBounds(allGeoPhotos.map((p) => [p.latitude, p.longitude]));
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 7, animate: false });
    }
  }, [allGeoPhotos, initialFocus]);

  // Toggle Hybrid basemap: Offline Vector <-> Online Street Tiles
  useEffect(() => {
    const map = mapRef.current;
    const vectorLayer = vectorLayerRef.current;
    const tileLayer = tileLayerRef.current;
    if (!map || !vectorLayer || !tileLayer) return;

    if (onlineTiles) {
      if (!map.hasLayer(tileLayer)) tileLayer.addTo(map);
      // Make offline vector layer transparent outline underneath so offline fallback stays seamless
      vectorLayer.setStyle({ fillOpacity: 0.12, opacity: 0.25 });
    } else {
      if (map.hasLayer(tileLayer)) map.removeLayer(tileLayer);
      vectorLayer.setStyle({ fillColor: '#1c212b', fillOpacity: 1, color: '#334155', weight: 0.75, opacity: 1 });
    }
  }, [onlineTiles]);

  // Render high-performance Canvas Heatmap overlay
  useEffect(() => {
    const map = mapRef.current;
    const canvas = heatCanvasRef.current;
    if (!map || !canvas) return;

    const size = map.getSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, size.x);
    const height = Math.max(1, size.y);

    // Align heatmap canvas inside Leaflet pane to current viewport origin
    const topLeft = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(canvas, topLeft);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!showHeatmap || visibleGeo.length === 0) return;

    if (!heatLutRef.current) {
      heatLutRef.current = buildHeatColorLut();
    }
    const lut = heatLutRef.current;

    // Draw grayscale alpha density onto offscreen canvas (1x CSS pixel resolution for blazing speed)
    const off = document.createElement('canvas');
    off.width = width;
    off.height = height;
    const octx = off.getContext('2d');
    if (!octx) return;

    const radius = heatRadius;
    const zoom = map.getZoom();
    // Dynamically soften per-point alpha at low zoom where points overlap heavily
    const pointAlpha = Math.max(0.08, Math.min(0.45, 0.14 + (zoom - 2) * 0.03));

    // Pre-render reusable radial brush stamp once per draw
    const brush = document.createElement('canvas');
    brush.width = radius * 2;
    brush.height = radius * 2;
    const bctx = brush.getContext('2d')!;
    const grad = bctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
    grad.addColorStop(0, `rgba(0,0,0,${pointAlpha})`);
    grad.addColorStop(0.55, `rgba(0,0,0,${pointAlpha * 0.45})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    bctx.fillStyle = grad;
    bctx.fillRect(0, 0, radius * 2, radius * 2);

    const bounds = map.getBounds().pad(0.15);
    for (const p of visibleGeo) {
      if (!bounds.contains([p.latitude, p.longitude])) continue;
      const pt = map.latLngToContainerPoint([p.latitude, p.longitude]);
      octx.drawImage(brush, pt.x - radius, pt.y - radius);
    }

    // Colorize alpha channel using LUT in one tight typed-array pass
    const imgData = octx.getImageData(0, 0, width, height);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a === 0) continue;
      const idx = a * 4;
      data[i] = lut[idx];
      data[i + 1] = lut[idx + 1];
      data[i + 2] = lut[idx + 2];
      data[i + 3] = Math.min(220, lut[idx + 3]);
    }
    octx.putImageData(imgData, 0, 0);

    ctx.scale(dpr, dpr);
    ctx.drawImage(off, 0, 0, width, height);
  }, [visibleGeo, showHeatmap, heatRadius, mapVersion]);

  // Render interactive cluster markers
  useEffect(() => {
    const map = mapRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    markersLayer.clearLayers();
    if (!showPins || visibleGeo.length === 0) return;

    const bounds = map.getBounds().pad(0.1);
    const inView = visibleGeo.filter((p) => bounds.contains([p.latitude, p.longitude]));
    const clusters = clusterPhotos(map, inView, 48);

    for (const cluster of clusters) {
      const count = cluster.photos.length;
      const isSelected = selectedCluster?.id === cluster.id;
      const diam = count >= 100 ? 38 : count >= 20 ? 32 : count >= 5 ? 28 : 24;
      const label = count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);
      const title = escapeAttr(`${count} photo${count === 1 ? '' : 's'}`);

      const icon = L.divIcon({
        className: 'suvadu-cluster-icon',
        iconSize: [diam, diam],
        iconAnchor: [diam / 2, diam / 2],
        html: `<div title="${title}" style="
          width:${diam}px;height:${diam}px;border-radius:9999px;
          display:flex;align-items:center;justify-content:center;
          font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;
          background:${isSelected ? '#f59e0b' : 'rgba(24,24,27,0.88)'};
          color:${isSelected ? '#09090b' : '#fde68a'};
          border:2px solid ${isSelected ? '#fef08a' : 'rgba(245,158,11,0.8)'};
          box-shadow:0 4px 12px rgba(0,0,0,0.45);
          cursor:pointer;
        ">${label}</div>`,
      });

      const marker = L.marker([cluster.lat, cluster.lng], { icon });
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        setSelectedCluster(cluster);
      });
      marker.addTo(markersLayer);
    }
  }, [visibleGeo, showPins, mapVersion, selectedCluster?.id]);

  const handleFitPhotos = () => {
    const map = mapRef.current;
    if (!map || visibleGeo.length === 0) return;
    const bounds = L.latLngBounds(visibleGeo.map((p) => [p.latitude, p.longitude]));
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 12 });
    }
  };

  const handleResetWorld = () => {
    mapRef.current?.setView([20, 0], 2);
  };

  const visiblePeople = useMemo(
    () => people.filter((p) => !p.isHidden),
    [people]
  );

  return (
    <div className="flex-1 flex flex-col bg-zinc-950 overflow-hidden relative">
      {/* Map Toolbar */}
      <div className="shrink-0 bg-zinc-900/60 border-b border-zinc-800/80 px-4 py-2 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Globe className="w-4 h-4 text-amber-400 shrink-0" />
          <h1 className="text-[13px] font-semibold text-zinc-100">World Map</h1>
          <span className="text-[11px] text-zinc-500 tabular-nums shrink-0">
            {visibleGeo.length} geotagged
            {skippedZeroCount > 0 ? ` • ${skippedZeroCount} empty (0,0) skipped` : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Search */}
          <div className="relative w-36 lg:w-44">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter photos…"
              className="w-full h-7 pl-7 pr-6 rounded-md bg-zinc-950/70 border border-zinc-800 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500/70"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Person filter */}
          {visiblePeople.length > 0 && (
            <select
              value={personFilter}
              onChange={(e) => setPersonFilter(e.target.value)}
              title="Filter by person"
              className="h-7 px-2 rounded-md bg-zinc-950/70 border border-zinc-800 text-[11px] text-zinc-200 focus:outline-none focus:border-amber-500/70 cursor-pointer"
            >
              <option value="">All people</option>
              {visiblePeople.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name || 'Unnamed person'} ({p.photoCount})
                </option>
              ))}
            </select>
          )}

          {/* Starred toggle */}
          <button
            onClick={() => setStarredOnly((v) => !v)}
            title="Show starred photos only"
            className={`h-7 px-2 rounded-md border text-[11px] flex items-center cursor-pointer transition-colors ${
              starredOnly
                ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                : 'bg-zinc-950/50 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${starredOnly ? 'fill-amber-400 text-amber-400' : ''}`} />
          </button>

          <span className="h-4 w-px bg-zinc-800 mx-0.5" />

          {/* Heatmap toggle + radius */}
          <button
            onClick={() => setShowHeatmap((v) => !v)}
            title="Toggle heatmap overlay"
            className={`h-7 px-2 rounded-md border text-[11px] flex items-center gap-1 cursor-pointer transition-colors ${
              showHeatmap
                ? 'bg-orange-500/15 border-orange-500/50 text-orange-300'
                : 'bg-zinc-950/50 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Heat</span>
          </button>

          {showHeatmap && (
            <input
              type="range"
              min={14}
              max={54}
              step={2}
              value={heatRadius}
              onChange={(e) => setHeatRadius(Number(e.target.value))}
              title={`Heat radius: ${heatRadius}px`}
              className="w-16 accent-orange-500 cursor-pointer hidden lg:block"
            />
          )}

          {/* Pins toggle */}
          <button
            onClick={() => setShowPins((v) => !v)}
            title="Toggle cluster pins"
            className={`h-7 px-2 rounded-md border text-[11px] flex items-center gap-1 cursor-pointer transition-colors ${
              showPins
                ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                : 'bg-zinc-950/50 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Pins</span>
          </button>

          <span className="h-4 w-px bg-zinc-800 mx-0.5" />

          {/* Hybrid Basemap toggle */}
          <button
            onClick={() => setOnlineTiles((v) => !v)}
            title={
              onlineTiles
                ? 'Using online street tiles (click to switch to 100% offline vector map)'
                : 'Using 100% offline vector map (click to load online street tiles)'
            }
            className={`h-7 px-2.5 rounded-md border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
              onlineTiles
                ? 'bg-sky-500/15 border-sky-500/50 text-sky-300'
                : 'bg-zinc-950/50 border-zinc-800 text-zinc-300 hover:text-zinc-100'
            }`}
          >
            {onlineTiles ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            <span>{onlineTiles ? 'Street (Online)' : 'Offline Map'}</span>
          </button>

          {/* Fit / World */}
          <button
            onClick={handleFitPhotos}
            disabled={visibleGeo.length === 0}
            title="Zoom to fit all geotagged photos"
            className="h-7 px-2 rounded-md bg-zinc-950/50 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-zinc-100 disabled:opacity-40 text-[11px] flex items-center gap-1 cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
            <span className="hidden xl:inline">Fit</span>
          </button>
          <button
            onClick={handleResetWorld}
            title="Reset to full world view"
            className="h-7 px-2 rounded-md bg-zinc-950/50 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-zinc-100 text-[11px] flex items-center gap-1 cursor-pointer"
          >
            <Layers className="w-3 h-3" />
            <span className="hidden xl:inline">World</span>
          </button>
        </div>
      </div>

      {/* Map Canvas + Optional Selected Cluster Drawer */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        <div className={`flex-1 relative min-w-0 ${onlineTiles ? 'suvadu-dark-tiles' : ''}`}>
          {/* Leaflet container (heatmap canvas lives inside custom pane below cluster markers) */}
          <div ref={mapHostRef} className="w-full h-full z-0" />

          {/* Empty state overlay */}
          {allGeoPhotos.length === 0 && (
            <div className="absolute inset-0 z-[500] flex items-center justify-center pointer-events-none">
              <div className="bg-zinc-900/90 backdrop-blur-md border border-zinc-800 rounded-xl px-6 py-5 text-center max-w-sm shadow-2xl">
                <MapPin className="w-7 h-7 text-amber-400 mx-auto mb-2" />
                <h2 className="text-sm font-semibold text-zinc-100 mb-1">
                  No geotagged photos found
                </h2>
                <p className="text-[12px] text-zinc-400">
                  Photos containing GPS EXIF coordinates will automatically appear as a heatmap here.
                </p>
              </div>
            </div>
          )}

          {/* Legend badge */}
          {showHeatmap && visibleGeo.length > 0 && (
            <div className="absolute left-3 bottom-3 z-[500] bg-zinc-950/80 backdrop-blur-sm border border-zinc-800/80 rounded-lg px-2.5 py-1.5 flex items-center gap-2 pointer-events-none text-[10px] text-zinc-400">
              <span>Low</span>
              <div
                className="w-20 h-2 rounded-full"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(245,158,11,0.45), #f97316, #ef4444, #fef08a)',
                }}
              />
              <span>High density</span>
            </div>
          )}
        </div>

        {/* Selected Cluster Photo Drawer */}
        {selectedCluster && (
          <aside className="w-80 shrink-0 bg-zinc-900 border-l border-zinc-800/80 flex flex-col overflow-hidden z-[600]">
            <div className="px-3.5 py-2.5 border-b border-zinc-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-zinc-100">
                  {selectedCluster.photos.length}{' '}
                  {selectedCluster.photos.length === 1 ? 'photo' : 'photos'} here
                </div>
                <div className="text-[10px] text-zinc-500 tabular-nums">
                  {selectedCluster.lat.toFixed(4)}, {selectedCluster.lng.toFixed(4)}
                </div>
              </div>
              <button
                onClick={() => setSelectedCluster(null)}
                className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              <div className="grid grid-cols-3 gap-2">
                {selectedCluster.photos.slice(0, 120).map((photo) => (
                  <button
                    key={photo.id}
                    onClick={() => onOpenPhoto(photo.id, selectedCluster.photos)}
                    title={`${photo.fileName} • ${formatDateShort(photo.dateTaken)}`}
                    className="group relative aspect-square rounded-md overflow-hidden bg-zinc-950 ring-1 ring-zinc-800 hover:ring-amber-400 transition-all cursor-pointer"
                  >
                    <img
                      src={thumbUrl(photo.id)}
                      alt={photo.fileName}
                      decoding="async"
                      draggable={false}
                      style={
                        photo.rotation ? { transform: `rotate(${photo.rotation}deg)` } : undefined
                      }
                      className="w-full h-full object-cover"
                    />
                    {photo.isFavorite && (
                      <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400 absolute top-1 left-1 drop-shadow" />
                    )}
                  </button>
                ))}
              </div>
              {selectedCluster.photos.length > 120 && (
                <p className="text-[10px] text-zinc-500 text-center mt-3">
                  Showing first 120 of {selectedCluster.photos.length}. Zoom in to split this cluster.
                </p>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};

export default MapView;
