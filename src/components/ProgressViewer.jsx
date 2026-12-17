import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMediaQuery } from 'usehooks-ts';
import { Map as MapLibreMap, NavigationControl, addProtocol, setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Protocol } from 'pmtiles';
import along from '@turf/along';
import turfLength from '@turf/length';
import { lineString as turfLineString } from '@turf/helpers';
import {
    ArrowLeft,
    Clock,
    Download,
    Film,
    Globe,
    MapPin,
    Minus,
    Pause,
    Play,
    Plus,
    Satellite,
    SlidersHorizontal,
    X,
    ZoomIn
} from 'lucide-react';
import {
    PORTUGAL_MAX_BOUNDS,
    SATELLITE_INSERT_BEFORE_LAYER,
    createPortugalBasemapStyle
} from '../utils/portugalBasemapStyle';
import { createSatelliteMonthLru } from '../utils/satelliteLru';
import {
    formatAcquisitionDisplay,
    validateSatelliteCorridor,
    validateSatelliteManifest
} from '../utils/satelliteSchema';
import {
    WATERMARK_URL,
    computeSquareCrop,
    drawExportFrameOverlay,
    encodeCanvasVideo,
    encodeGif89a,
    getBestVideoMimeType,
    triggerBlobDownload
} from '../utils/timelapseExport';

let mapLibreRuntimeConfigured = false;

function ensureMapLibreRuntime() {
    if (mapLibreRuntimeConfigured) return;
    setWorkerUrl(maplibreWorkerUrl);
    const protocol = new Protocol();
    addProtocol('pmtiles', protocol.tile);
    mapLibreRuntimeConfigured = true;
}

function resolveSatelliteBaseUrl() {
    const override = import.meta.env.VITE_SATELLITE_BASE_URL?.trim();
    if (override) return override.replace(/\/+$/, '');
    const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
    return `${window.location.origin}${base}/data/satellite`;
}

const POI_KIND_COLORS = {
    station: '#0f172a',
    bridge: '#0284c7',
    tunnel: '#7c3aed',
    depot: '#d97706',
    junction: '#059669',
    subtroco: '#64748b',
    viaduct: '#0891b2'
};

const COPY = {
    pt: {
        back: 'Voltar',
        title: 'Progresso por Satélite',
        subtitle: 'Sentinel-2 L2A · Corredor Alta Velocidade',
        loading: 'A carregar corredor ferroviário...',
        loadError: 'Não foi possível carregar os dados do corredor.',
        emptyMonthsTitle: 'Sem imagens Sentinel-2 geradas ainda',
        emptyMonthsHint:
            'Adicione as credenciais CDSE ao ficheiro .env e execute npm run satellite:fetch -- --month 2026-09. O traçado RECAPE, POIs e mapa base de Portugal permanecem interativos.',
        pkLabel: 'Quilómetro (Norte → Sul)',
        dateLabel: 'Imagem Sentinel-2',
        zoomLabel: 'Zoom',
        play: 'Reproduzir timelapse',
        pause: 'Pausar timelapse',
        compare: 'Comparar linha de base',
        baseline: 'Base',
        current: 'Atual',
        showRailLine: 'Mostrar traçado',
        showExportLocations: 'Mostrar locais',
        exportBtn: 'Exportar',
        exportHint: 'Arraste ou faça zoom para enquadrar',
        exportSpeed: 'Duração por mês',
        exportGif: 'Exportar GIF',
        exportVideo: 'Exportar Vídeo',
        exportVideoUnsupported: 'Vídeo indisponível neste navegador',
        exportClose: 'Fechar',
        exportCapturing: 'A capturar',
        exportEncoding: 'A codificar',
        exportReady: 'Exportação concluída:',
        exportDownloadAgain: 'Descarregar novamente'
    },
    en: {
        back: 'Back',
        title: 'Satellite Progress',
        subtitle: 'Sentinel-2 L2A · High-Speed Rail Corridor',
        loading: 'Loading rail corridor...',
        loadError: 'Unable to load corridor data.',
        emptyMonthsTitle: 'No Sentinel-2 snapshots generated yet',
        emptyMonthsHint:
            'Add CDSE credentials to .env and run npm run satellite:fetch -- --month 2026-09. The RECAPE centerline, POIs, and Portugal basemap remain interactive.',
        pkLabel: 'Kilometer (North → South)',
        dateLabel: 'Sentinel-2 Image',
        zoomLabel: 'Zoom',
        play: 'Play timelapse',
        pause: 'Pause timelapse',
        compare: 'Compare baseline',
        baseline: 'Baseline',
        current: 'Current',
        showRailLine: 'Show rail line',
        showExportLocations: 'Show locations',
        exportBtn: 'Export',
        exportHint: 'Pan or zoom to frame',
        exportSpeed: 'Per-month duration',
        exportGif: 'Export GIF',
        exportVideo: 'Export Video',
        exportVideoUnsupported: 'Video export unsupported in this browser',
        exportClose: 'Close',
        exportCapturing: 'Capturing',
        exportEncoding: 'Encoding',
        exportReady: 'Export ready:',
        exportDownloadAgain: 'Download again'
    }
};

function ProgressViewer({ lang, setLang }) {
    const t = COPY[lang] || COPY.en;
    const baseUrl = useMemo(() => resolveSatelliteBaseUrl(), []);
    const isMobile = useMediaQuery('(max-width: 767px)');

    const mapContainerRef = useRef(null);
    const rootRef = useRef(null);
    const mapRef = useRef(null);
    const topBarRef = useRef(null);
    const bottomPanelRef = useRef(null);
    const squareViewportRef = useRef(null);
    const lruRef = useRef(createSatelliteMonthLru(3));
    const isProgrammaticZoomRef = useRef(false);
    const pkRef = useRef(0);
    const isExportingRef = useRef(false);

    const [manifest, setManifest] = useState(null);
    const [corridor, setCorridor] = useState(null);
    const [loadError, setLoadError] = useState(null);
    const [mapReady, setMapReady] = useState(false);

    const [pk, setPk] = useState(0);
    const [zoom, setZoom] = useState(12.5);
    const [selectedMonthIdx, setSelectedMonthIdx] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [compareMode, setCompareMode] = useState(false);
    const [baselineMonth, setBaselineMonth] = useState('');
    const [compareMix, setCompareMix] = useState(1);
    const [activePoiId, setActivePoiId] = useState(null);
    const [showRailLine, setShowRailLine] = useState(true);

    const [exportMode, setExportMode] = useState(false);
    const [showExportLocations, setShowExportLocations] = useState(true);
    const [previewPk, setPreviewPk] = useState(0);
    const [exportSpeedMs, setExportSpeedMs] = useState(1000);
    const [isExporting, setIsExporting] = useState(false);
    const [exportStatus, setExportStatus] = useState('');
    const [exportError, setExportError] = useState('');
    const [lastExport, setLastExport] = useState(null);
    const [squareBox, setSquareBox] = useState({ left: 16, top: 80, size: 280 });

    const videoSupport = useMemo(() => getBestVideoMimeType(), []);

    useEffect(() => {
        return () => {
            if (lastExport?.url) {
                URL.revokeObjectURL(lastExport.url);
            }
        };
    }, [lastExport]);

    useEffect(() => {
        pkRef.current = pk;
    }, [pk]);

    // Load manifest + default corridor
    useEffect(() => {
        let cancelled = false;
        async function loadData() {
            try {
                const mRes = await fetch(`${baseUrl}/manifest.json`);
                if (!mRes.ok) throw new Error(`HTTP ${mRes.status} loading manifest.json`);
                const mJson = await mRes.json();
                const mCheck = validateSatelliteManifest(mJson);
                if (!mCheck.success) {
                    throw new Error(`Invalid manifest.json: ${mCheck.errors[0]}`);
                }

                const defaultSummary =
                    mCheck.data.corridors.find((c) => c.id === mCheck.data.defaultCorridorId) ||
                    mCheck.data.corridors[0];
                const corridorUrl = defaultSummary.corridorUrl.startsWith('http')
                    ? defaultSummary.corridorUrl
                    : `${baseUrl}/${defaultSummary.corridorUrl.replace(/^\/+/, '')}`;

                const cRes = await fetch(corridorUrl);
                if (!cRes.ok) throw new Error(`HTTP ${cRes.status} loading corridor`);
                const cJson = await cRes.json();
                const cCheck = validateSatelliteCorridor(cJson);
                if (!cCheck.success) {
                    throw new Error(`Invalid corridor JSON: ${cCheck.errors[0]}`);
                }

                if (cancelled) return;
                setManifest(mCheck.data);
                setCorridor(cCheck.data);

                const monthsList = mCheck.data.months;
                if (monthsList.length > 0) {
                    setSelectedMonthIdx(monthsList.length - 1);
                    setBaselineMonth(monthsList[0].month);
                }
            } catch (err) {
                if (!cancelled) {
                    setLoadError(err instanceof Error ? err.message : String(err));
                }
            }
        }
        loadData();
        return () => {
            cancelled = true;
        };
    }, [baseUrl]);

    const turfLine = useMemo(() => {
        if (!corridor) return null;
        const coords =
            corridor.fullCenterline?.geometry?.coordinates ||
            corridor.centerline.geometry.coordinates;
        return turfLineString(coords);
    }, [corridor]);

    const lineLengthKm = useMemo(() => {
        if (!turfLine) return 0;
        return turfLength(turfLine, { units: 'kilometers' });
    }, [turfLine]);

    const cumulativeKm = useMemo(() => {
        if (!turfLine) return [];
        const coords = turfLine.geometry.coordinates;
        const out = [0];
        let acc = 0;
        for (let i = 1; i < coords.length; i += 1) {
            acc += turfLength(turfLineString([coords[i - 1], coords[i]]), { units: 'kilometers' });
            out.push(acc);
        }
        return out;
    }, [turfLine]);

    const estimatePkForLngLat = useCallback(
        (lng, lat) => {
            if (!turfLine || cumulativeKm.length < 2) return pkRef.current;
            const coords = turfLine.geometry.coordinates;
            const cosLat = Math.cos((lat * Math.PI) / 180);
            let bestDistSq = Infinity;
            let bestPk = 0;

            for (let i = 0; i < coords.length - 1; i += 1) {
                const [ax, ay] = coords[i];
                const [bx, by] = coords[i + 1];
                const dx = (bx - ax) * cosLat;
                const dy = by - ay;
                const lenSq = dx * dx + dy * dy;
                let tSeg = 0;
                if (lenSq > 0) {
                    const px = (lng - ax) * cosLat;
                    const py = lat - ay;
                    tSeg = Math.max(0, Math.min(1, (px * dx + py * dy) / lenSq));
                }
                const projX = ax + tSeg * (bx - ax);
                const projY = ay + tSeg * (by - ay);
                const ex = (lng - projX) * cosLat;
                const ey = lat - projY;
                const dSq = ex * ex + ey * ey;
                if (dSq < bestDistSq) {
                    bestDistSq = dSq;
                    bestPk =
                        cumulativeKm[i] +
                        tSeg * (cumulativeKm[i + 1] - cumulativeKm[i]);
                }
            }
            return bestPk;
        },
        [cumulativeKm, turfLine]
    );

    const estimateSquareCenterPk = useCallback(() => {
        const map = mapRef.current;
        if (!map || !mapReady) return pkRef.current;
        let centerCoord = map.getCenter();
        if (squareViewportRef.current) {
            const mapRect = map.getCanvas().getBoundingClientRect();
            const sqRect = squareViewportRef.current.getBoundingClientRect();
            if (mapRect.width > 0 && sqRect.width > 0) {
                const relX = sqRect.left + sqRect.width / 2 - mapRect.left;
                const relY = sqRect.top + sqRect.height / 2 - mapRect.top;
                centerCoord = map.unproject([relX, relY]);
            }
        }
        return estimatePkForLngLat(centerCoord.lng, centerCoord.lat);
    }, [estimatePkForLngLat, mapReady]);

    const getCoordAtPk = useCallback(
        (targetPk) => {
            if (!turfLine) return [-8.583539, 41.153923];
            const clamped = Math.max(0, Math.min(lineLengthKm, targetPk));
            const pt = along(turfLine, clamped, { units: 'kilometers' });
            return pt.geometry.coordinates;
        },
        [turfLine, lineLengthKm]
    );

    // Initialize single MapLibre GL instance
    useEffect(() => {
        if (!mapContainerRef.current || mapRef.current) return undefined;

        ensureMapLibreRuntime();
        const lru = lruRef.current;

        const map = new MapLibreMap({
            container: mapContainerRef.current,
            style: createPortugalBasemapStyle(),
            center: [-8.583539, 41.153923],
            zoom: 12.5,
            minZoom: 10,
            maxZoom: 16,
            maxBounds: PORTUGAL_MAX_BOUNDS,
            attributionControl: true,
            canvasContextAttributes: { preserveDrawingBuffer: true }
        });

        map.addControl(new NavigationControl({ showCompass: true }), 'bottom-right');

        const handleZoom = () => {
            if (isProgrammaticZoomRef.current) return;
            const nextZoom = Number(map.getZoom().toFixed(2));
            setZoom(nextZoom);
        };

        map.on('zoom', handleZoom);
        map.on('load', () => {
            setMapReady(true);
        });

        mapRef.current = map;

        return () => {
            map.off('zoom', handleZoom);
            map.remove();
            mapRef.current = null;
            setMapReady(false);
            lru.clear();
        };
    }, []);

    // Add corridor GeoJSON layers once map and corridor are ready
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady || !corridor) return;

        const startCoord = getCoordAtPk(pkRef.current);
        const poiCollection = {
            type: 'FeatureCollection',
            features: corridor.pois.map((poi) => ({
                type: 'Feature',
                properties: {
                    id: poi.id,
                    kind: poi.kind,
                    pk: poi.pk,
                    featured: poi.featured !== false,
                    lengthMeters: poi.lengthMeters ?? null,
                    color: POI_KIND_COLORS[poi.kind] || '#0f172a',
                    label: poi.label[lang] || poi.label.en
                },
                geometry: {
                    type: 'Point',
                    coordinates: poi.coordinates
                }
            }))
        };

        const connectionsData = corridor.connections || {
            type: 'FeatureCollection',
            features: []
        };

        const pkPoint = {
            type: 'Feature',
            properties: {},
            geometry: {
                type: 'Point',
                coordinates: startCoord
            }
        };

        if (!map.getSource('corridor-buffer')) {
            map.addSource('corridor-buffer', {
                type: 'geojson',
                data: corridor.bufferPolygon
            });
            map.addLayer({
                id: 'corridor-buffer-fill',
                type: 'fill',
                source: 'corridor-buffer',
                layout: { visibility: 'visible' },
                paint: {
                    'fill-color': '#0284c7',
                    'fill-opacity': 0.03
                }
            });
            map.addLayer({
                id: 'corridor-buffer-outline',
                type: 'line',
                source: 'corridor-buffer',
                layout: { visibility: 'visible' },
                paint: {
                    'line-color': '#38bdf8',
                    'line-width': 1.2,
                    'line-dasharray': [4, 4],
                    'line-opacity': 0.3
                }
            });
        } else {
            map.getSource('corridor-buffer').setData(corridor.bufferPolygon);
        }

        if (!map.getSource('corridor-line')) {
            map.addSource('corridor-line', {
                type: 'geojson',
                data: corridor.centerline
            });
            map.addLayer({
                id: 'corridor-centerline-casing',
                type: 'line',
                source: 'corridor-line',
                layout: { 'line-cap': 'butt', 'line-join': 'round', visibility: 'visible' },
                paint: {
                    'line-color': '#ffffff',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.4, 15, 3.8],
                    'line-dasharray': [3, 3],
                    'line-opacity': 0.25
                }
            });
            map.addLayer({
                id: 'corridor-centerline',
                type: 'line',
                source: 'corridor-line',
                layout: { 'line-cap': 'butt', 'line-join': 'round', visibility: 'visible' },
                paint: {
                    'line-color': '#0284c7',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.2, 15, 2.2],
                    'line-dasharray': [3, 3],
                    'line-opacity': 0.55
                }
            });
        } else {
            map.getSource('corridor-line').setData(corridor.centerline);
        }

        if (!map.getSource('corridor-connections')) {
            map.addSource('corridor-connections', {
                type: 'geojson',
                data: connectionsData
            });
            map.addLayer({
                id: 'corridor-connections-casing',
                type: 'line',
                source: 'corridor-connections',
                layout: { 'line-cap': 'butt', 'line-join': 'round', visibility: 'visible' },
                paint: {
                    'line-color': '#ffffff',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.4, 15, 3.8],
                    'line-dasharray': [3, 3],
                    'line-opacity': 0.25
                }
            });
            map.addLayer({
                id: 'corridor-connections',
                type: 'line',
                source: 'corridor-connections',
                layout: { 'line-cap': 'butt', 'line-join': 'round', visibility: 'visible' },
                paint: {
                    'line-color': '#059669',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.2, 15, 2.2],
                    'line-dasharray': [3, 3],
                    'line-opacity': 0.65
                }
            });
        } else {
            map.getSource('corridor-connections').setData(connectionsData);
        }

        if (!map.getSource('corridor-pois')) {
            map.addSource('corridor-pois', {
                type: 'geojson',
                data: poiCollection
            });
            map.addLayer({
                id: 'corridor-pois-circle',
                type: 'circle',
                source: 'corridor-pois',
                paint: {
                    'circle-radius': [
                        'case',
                        ['==', ['get', 'featured'], true],
                        ['interpolate', ['linear'], ['zoom'], 10, 4.5, 14, 7],
                        ['interpolate', ['linear'], ['zoom'], 10, 3, 14, 5]
                    ],
                    'circle-color': ['get', 'color'],
                    'circle-stroke-color': '#ffffff',
                    'circle-stroke-width': ['case', ['==', ['get', 'featured'], true], 2, 1.5]
                }
            });
            map.addLayer({
                id: 'corridor-pois-label',
                type: 'symbol',
                source: 'corridor-pois',
                minzoom: 11.2,
                filter: ['==', ['get', 'featured'], true],
                layout: {
                    'text-field': ['get', 'label'],
                    'text-font': ['Noto Sans Bold'],
                    'text-size': 11,
                    'text-offset': [1.1, 0],
                    'text-anchor': 'left',
                    'text-allow-overlap': false
                },
                paint: {
                    'text-color': '#0f172a',
                    'text-halo-color': '#ffffff',
                    'text-halo-width': 1.8
                }
            });
            map.addLayer({
                id: 'corridor-pois-label-secondary',
                type: 'symbol',
                source: 'corridor-pois',
                minzoom: 12.4,
                filter: ['!=', ['get', 'featured'], true],
                layout: {
                    'text-field': ['get', 'label'],
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 10,
                    'text-offset': [1, 0],
                    'text-anchor': 'left',
                    'text-allow-overlap': false
                },
                paint: {
                    'text-color': '#334155',
                    'text-halo-color': '#ffffff',
                    'text-halo-width': 1.6
                }
            });
        } else {
            map.getSource('corridor-pois').setData(poiCollection);
        }

        if (!map.getSource('corridor-pk-marker')) {
            map.addSource('corridor-pk-marker', {
                type: 'geojson',
                data: pkPoint
            });
            map.addLayer({
                id: 'corridor-pk-halo',
                type: 'circle',
                source: 'corridor-pk-marker',
                paint: {
                    'circle-radius': 11,
                    'circle-color': '#f59e0b',
                    'circle-opacity': 0.28
                }
            });
            map.addLayer({
                id: 'corridor-pk-dot',
                type: 'circle',
                source: 'corridor-pk-marker',
                paint: {
                    'circle-radius': 6,
                    'circle-color': '#f59e0b',
                    'circle-stroke-color': '#ffffff',
                    'circle-stroke-width': 2.5
                }
            });
        }

        map.jumpTo({ center: getCoordAtPk(pkRef.current), zoom: 12.5 });
    }, [corridor, getCoordAtPk, lang, mapReady]);

    // Toggle translucent rail corridor line, connections & buffer visibility
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady || !corridor) return;
        const visibility = showRailLine ? 'visible' : 'none';
        for (const layerId of [
            'corridor-buffer-fill',
            'corridor-buffer-outline',
            'corridor-centerline-casing',
            'corridor-centerline',
            'corridor-connections-casing',
            'corridor-connections'
        ]) {
            if (map.getLayer(layerId)) {
                map.setLayoutProperty(layerId, 'visibility', visibility);
            }
        }
    }, [corridor, mapReady, showRailLine]);

    // Toggle important location (POI) circles and labels in export mode
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady || !corridor) return;
        const visibility = !exportMode || showExportLocations ? 'visible' : 'none';
        for (const layerId of [
            'corridor-pois-circle',
            'corridor-pois-label',
            'corridor-pois-label-secondary'
        ]) {
            if (map.getLayer(layerId)) {
                map.setLayoutProperty(layerId, 'visibility', visibility);
            }
        }
    }, [corridor, exportMode, mapReady, showExportLocations]);

    // Keep live preview PK synchronized with square viewfinder center in export mode
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady || !exportMode) return undefined;

        const updatePreviewPk = () => {
            setPreviewPk(estimateSquareCenterPk());
        };
        updatePreviewPk();
        map.on('move', updatePreviewPk);
        return () => {
            map.off('move', updatePreviewPk);
        };
    }, [estimateSquareCenterPk, exportMode, mapReady, squareBox]);

    // Center map vertically between top bar and bottom control dock on mobile
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady) return undefined;

        let lastPadKey = '';
        const applyLayout = () => {
            map.resize();
            if (!rootRef.current || !topBarRef.current || !bottomPanelRef.current) {
                if (lastPadKey !== '0:0') {
                    lastPadKey = '0:0';
                    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
                }
                return;
            }
            const rootRect = rootRef.current.getBoundingClientRect();
            const topRect = topBarRef.current.getBoundingClientRect();
            const bottomRect = bottomPanelRef.current.getBoundingClientRect();
            const viewportWidth = Math.round(rootRect.width);
            const viewportHeight = Math.round(rootRect.height);
            const topPad = Math.max(0, Math.ceil(topRect.bottom - rootRect.top));
            const bottomPad = Math.max(0, Math.ceil(rootRect.bottom - bottomRect.top));

            const availH = Math.max(180, viewportHeight - topPad - bottomPad - 24);
            const availW = Math.max(180, viewportWidth - 32);
            const size = Math.min(availW, availH, 520);
            const left = Math.round((viewportWidth - size) / 2);
            const top = Math.round(topPad + Math.max(12, (viewportHeight - topPad - bottomPad - size) / 2));
            setSquareBox((prev) =>
                prev.left === left && prev.top === top && prev.size === size
                    ? prev
                    : { left, top, size }
            );

            if (!isMobile) {
                if (lastPadKey !== '0:0') {
                    lastPadKey = '0:0';
                    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
                }
                return;
            }

            if (topPad + bottomPad < viewportHeight - 60) {
                const padKey = `${topPad}:${bottomPad}:${viewportHeight}`;
                if (padKey !== lastPadKey) {
                    lastPadKey = padKey;
                    map.setPadding({ top: topPad, bottom: bottomPad, left: 0, right: 0 });
                    if (!isExportingRef.current) {
                        map.jumpTo({ center: getCoordAtPk(pkRef.current) });
                    }
                }
            } else if (lastPadKey !== '0:0') {
                lastPadKey = '0:0';
                map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
            }
        };

        applyLayout();

        const observers = [];
        if (typeof ResizeObserver !== 'undefined') {
            const ro = new ResizeObserver(applyLayout);
            if (rootRef.current) ro.observe(rootRef.current);
            if (topBarRef.current) ro.observe(topBarRef.current);
            if (bottomPanelRef.current) ro.observe(bottomPanelRef.current);
            observers.push(ro);
        }
        window.addEventListener('resize', applyLayout);

        return () => {
            window.removeEventListener('resize', applyLayout);
            observers.forEach((ro) => ro.disconnect());
        };
    }, [compareMode, corridor, exportMode, getCoordAtPk, isMobile, mapReady]);

    // Click handler for POI circles on the map
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady) return undefined;

        const onPoiClick = (e) => {
            const feature = e.features?.[0];
            if (!feature) return;
            const targetPk = Number(feature.properties?.pk);
            const poiId = feature.properties?.id || null;
            if (!Number.isFinite(targetPk)) return;

            setActivePoiId(poiId);
            setPk(targetPk);
            const pkCoord = getCoordAtPk(targetPk);
            const src = map.getSource('corridor-pk-marker');
            if (src) {
                src.setData({
                    type: 'Feature',
                    properties: {},
                    geometry: { type: 'Point', coordinates: pkCoord }
                });
            }
            const targetCoord =
                feature.geometry?.type === 'Point' && Array.isArray(feature.geometry.coordinates)
                    ? feature.geometry.coordinates
                    : pkCoord;
            map.easeTo({ center: targetCoord, duration: 550 });
        };

        const onMouseEnter = () => {
            map.getCanvas().style.cursor = 'pointer';
        };
        const onMouseLeave = () => {
            map.getCanvas().style.cursor = '';
        };

        map.on('click', 'corridor-pois-circle', onPoiClick);
        map.on('mouseenter', 'corridor-pois-circle', onMouseEnter);
        map.on('mouseleave', 'corridor-pois-circle', onMouseLeave);

        return () => {
            map.off('click', 'corridor-pois-circle', onPoiClick);
            map.off('mouseenter', 'corridor-pois-circle', onMouseEnter);
            map.off('mouseleave', 'corridor-pois-circle', onMouseLeave);
        };
    }, [getCoordAtPk, mapReady]);

    const months = useMemo(() => manifest?.months || [], [manifest]);
    const activeMonthObj = months[selectedMonthIdx] || null;
    const activeMonth = activeMonthObj?.month || '';
    const activeAcquisition = useMemo(
        () => formatAcquisitionDisplay(activeMonthObj, lang),
        [activeMonthObj, lang]
    );

    // Manage WebGL raster sources/layers with max 3 months LRU cache
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady || !corridor || months.length === 0 || !activeMonthObj) {
            return;
        }

        const lru = lruRef.current;
        const monthMap = new Map(months.map((m) => [m.month, m]));
        const isComparing = compareMode && baselineMonth && baselineMonth !== activeMonth;
        const pinned = isComparing ? [baselineMonth] : [];

        const ensureLayer = (monthKey) => {
            const entry = monthMap.get(monthKey);
            if (!entry) return;
            const srcId = `sat-src-${monthKey}`;
            const layerId = `sat-layer-${monthKey}`;

            if (!map.getSource(srcId)) {
                const archiveUrl = entry.url.startsWith('http')
                    ? entry.url
                    : `${baseUrl}/${entry.url.replace(/^\/+/, '')}`;
                map.addSource(srcId, {
                    type: 'raster',
                    tiles: [`pmtiles://${archiveUrl}/{z}/{x}/{y}`],
                    tileSize: 256,
                    minzoom: corridor.minZoom,
                    maxzoom: corridor.maxZoom,
                    bounds: corridor.bounds
                });
            }

            if (!map.getLayer(layerId)) {
                const beforeId = map.getLayer(SATELLITE_INSERT_BEFORE_LAYER)
                    ? SATELLITE_INSERT_BEFORE_LAYER
                    : undefined;
                map.addLayer(
                    {
                        id: layerId,
                        type: 'raster',
                        source: srcId,
                        paint: {
                            'raster-opacity': 0,
                            'raster-fade-duration': 0
                        }
                    },
                    beforeId
                );
            }
        };

        const evictMonths = (evictedList) => {
            for (const oldMonth of evictedList) {
                const layerId = `sat-layer-${oldMonth}`;
                const srcId = `sat-src-${oldMonth}`;
                if (map.getLayer(layerId)) map.removeLayer(layerId);
                if (map.getSource(srcId)) map.removeSource(srcId);
            }
        };

        if (isComparing) {
            ensureLayer(baselineMonth);
            const baseTouch = lru.touch(baselineMonth, [activeMonth]);
            evictMonths(baseTouch.evicted);
        }

        ensureLayer(activeMonth);
        const activeTouch = lru.touch(activeMonth, pinned);
        evictMonths(activeTouch.evicted);

        const beforeId = map.getLayer(SATELLITE_INSERT_BEFORE_LAYER)
            ? SATELLITE_INSERT_BEFORE_LAYER
            : undefined;
        if (isComparing) {
            const baseLayer = `sat-layer-${baselineMonth}`;
            const topLayer = `sat-layer-${activeMonth}`;
            if (map.getLayer(baseLayer)) {
                map.moveLayer(baseLayer, beforeId);
                map.setPaintProperty(baseLayer, 'raster-opacity', 1);
            }
            if (map.getLayer(topLayer)) {
                map.moveLayer(topLayer, beforeId);
                map.setPaintProperty(topLayer, 'raster-opacity', compareMix);
            }
        }

        for (const cached of activeTouch.active) {
            const layerId = `sat-layer-${cached}`;
            if (!map.getLayer(layerId)) continue;
            if (isComparing) {
                if (cached !== baselineMonth && cached !== activeMonth) {
                    map.setPaintProperty(layerId, 'raster-opacity', 0);
                }
            } else {
                map.setPaintProperty(layerId, 'raster-opacity', cached === activeMonth ? 1 : 0);
            }
        }
    }, [
        activeMonth,
        activeMonthObj,
        baseUrl,
        baselineMonth,
        compareMix,
        compareMode,
        corridor,
        mapReady,
        months
    ]);

    // Timelapse playback interval
    useEffect(() => {
        if (!isPlaying || months.length <= 1) return undefined;
        const timer = window.setInterval(() => {
            setSelectedMonthIdx((prev) => (prev + 1) % months.length);
        }, 1200);
        return () => window.clearInterval(timer);
    }, [isPlaying, months.length]);

    const handlePkChange = (nextPk, animate = false) => {
        const clamped = Math.max(0, Math.min(lineLengthKm || 72, nextPk));
        setPk(clamped);
        setActivePoiId(null);

        const map = mapRef.current;
        if (!map) return;

        const coord = getCoordAtPk(clamped);
        const src = map.getSource('corridor-pk-marker');
        if (src) {
            src.setData({
                type: 'Feature',
                properties: {},
                geometry: { type: 'Point', coordinates: coord }
            });
        }

        if (animate) {
            map.easeTo({ center: coord, duration: 550 });
        } else {
            map.jumpTo({ center: coord });
        }
    };

    const handlePoiSelect = (poi) => {
        const clamped = Math.max(0, Math.min(lineLengthKm || 72, poi.pk));
        setPk(clamped);
        setActivePoiId(poi.id);

        const map = mapRef.current;
        if (!map) return;

        const pkCoord = getCoordAtPk(clamped);
        const src = map.getSource('corridor-pk-marker');
        if (src) {
            src.setData({
                type: 'Feature',
                properties: {},
                geometry: { type: 'Point', coordinates: pkCoord }
            });
        }
        map.easeTo({ center: poi.coordinates || pkCoord, duration: 550 });
    };

    const handleZoomChange = (nextZoom) => {
        const clamped = Math.max(10, Math.min(16, nextZoom));
        setZoom(clamped);
        const map = mapRef.current;
        if (!map) return;

        isProgrammaticZoomRef.current = true;
        map.jumpTo({ zoom: clamped });
        window.requestAnimationFrame(() => {
            isProgrammaticZoomRef.current = false;
        });
    };

    const runExport = async (format) => {
        if (isExportingRef.current) return;
        const map = mapRef.current;
        if (!map || !mapReady || months.length === 0 || !squareViewportRef.current) return;

        isExportingRef.current = true;
        setIsExporting(true);
        setExportError('');
        setIsPlaying(false);

        const prevMonthIdx = selectedMonthIdx;
        const prevCompare = compareMode;
        setCompareMode(false);

        const waitFrames = (count = 2) =>
            new Promise((resolve) => {
                const step = (left) => {
                    if (left <= 0) resolve();
                    else window.requestAnimationFrame(() => step(left - 1));
                };
                step(count);
            });

        const waitForMapRender = () =>
            new Promise((resolve) => {
                let doneCalled = false;
                const finish = () => {
                    if (doneCalled) return;
                    doneCalled = true;
                    window.clearTimeout(fallbackTimer);
                    map.off('idle', onIdle);
                    map.once('render', () => window.requestAnimationFrame(resolve));
                    map.triggerRepaint();
                };
                const onIdle = () => finish();
                const fallbackTimer = window.setTimeout(finish, 4500);
                map.on('idle', onIdle);
                if (map.loaded() && map.areTilesLoaded()) {
                    window.setTimeout(() => {
                        if (map.areTilesLoaded()) finish();
                    }, 120);
                }
            });

        const setPkMarkerVisible = (visible) => {
            const val = visible ? 'visible' : 'none';
            for (const id of ['corridor-pk-halo', 'corridor-pk-dot']) {
                if (map.getLayer(id)) {
                    map.setLayoutProperty(id, 'visibility', val);
                }
            }
        };

        try {
            await document.fonts?.load('700 20px "Atkinson Hyperlegible Mono"').catch(() => {});
            setPkMarkerVisible(false);
            await waitFrames(2);

            const targetSize = format === 'gif' ? 540 : 720;
            const rgbaFrames = [];
            const frameCanvases = [];

            for (let i = 0; i < months.length; i += 1) {
                const monthEntry = months[i];
                setExportStatus(`${t.exportCapturing} ${i + 1}/${months.length} (${monthEntry.month})...`);
                setSelectedMonthIdx(i);
                await waitFrames(3);
                await waitForMapRender();

                const mapCanvas = map.getCanvas();
                const mapRect = mapCanvas.getBoundingClientRect();
                const squareRect = squareViewportRef.current.getBoundingClientRect();
                const { sx, sy, sSize } = computeSquareCrop(
                    mapCanvas.width,
                    mapCanvas.height,
                    mapRect,
                    squareRect
                );

                const frameCanvas = document.createElement('canvas');
                frameCanvas.width = targetSize;
                frameCanvas.height = targetSize;
                const ctx = frameCanvas.getContext('2d');
                ctx.drawImage(mapCanvas, sx, sy, sSize, sSize, 0, 0, targetSize, targetSize);

                const centerPk = estimateSquareCenterPk();
                const exportLabel =
                    formatAcquisitionDisplay(monthEntry, lang)?.exportDate || monthEntry.month;

                drawExportFrameOverlay(ctx, targetSize, {
                    month: exportLabel,
                    pkKm: centerPk,
                    watermarkUrl: WATERMARK_URL
                });

                if (format === 'gif') {
                    rgbaFrames.push(ctx.getImageData(0, 0, targetSize, targetSize).data);
                } else {
                    frameCanvases.push(frameCanvas);
                }
            }

            setExportStatus(`${t.exportEncoding} ${format.toUpperCase()}...`);
            await waitFrames(1);

            const pkSlug = Math.round(estimateSquareCenterPk() * 10) / 10;
            const rangeSlug = `${months[0].month}_${months[months.length - 1].month}`;
            let blob;
            let ext;
            if (format === 'gif') {
                const gifBytes = encodeGif89a(rgbaFrames, {
                    width: targetSize,
                    height: targetSize,
                    delayCs: Math.round(exportSpeedMs / 10)
                });
                blob = new Blob([gifBytes], { type: 'image/gif' });
                ext = 'gif';
            } else {
                const res = await encodeCanvasVideo(frameCanvases, {
                    width: targetSize,
                    height: targetSize,
                    holdMs: exportSpeedMs,
                    fadeMs: 250
                });
                blob = res.blob;
                ext = res.ext;
            }

            const filename = `lav-timelapse-pk${pkSlug}-${rangeSlug}.${ext}`;
            const url = triggerBlobDownload(blob, filename);
            setLastExport((prev) => {
                if (prev?.url) URL.revokeObjectURL(prev.url);
                return { url, filename, kind: ext.toUpperCase() };
            });
            setExportStatus('');
        } catch (err) {
            setExportError(err instanceof Error ? err.message : String(err));
            setExportStatus('');
        } finally {
            setPkMarkerVisible(true);
            setCompareMode(prevCompare);
            setSelectedMonthIdx(prevMonthIdx);
            isExportingRef.current = false;
            setIsExporting(false);
        }
    };

    const maxPk = lineLengthKm > 0 ? lineLengthKm : corridor?.totalLengthKm || 71.1;

    return (
        <div
            ref={rootRef}
            className="fixed inset-0 w-full h-[100dvh] overflow-hidden overscroll-none touch-none bg-slate-100 font-sans select-none"
        >
            <div ref={mapContainerRef} className="absolute inset-0 w-full h-full" />

            {/* Top Floating Bar */}
            <div
                ref={topBarRef}
                className="touch-auto absolute top-3 left-3 right-3 sm:top-4 sm:left-4 sm:right-4 z-20 flex flex-nowrap items-center justify-between gap-2 pointer-events-none"
            >
                <div className="pointer-events-auto min-w-0 flex items-center gap-2.5 sm:gap-3 bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-lg rounded-2xl px-3 py-2 sm:px-4 sm:py-2.5">
                    <Link
                        to="/"
                        className="shrink-0 inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-slate-950 bg-slate-100 hover:bg-slate-200 px-2.5 py-1.5 rounded-lg transition-colors"
                    >
                        <ArrowLeft size={14} />
                        {t.back}
                    </Link>
                    <div className="h-5 w-px bg-slate-200 shrink-0" />
                    <div className="flex items-center gap-2 min-w-0">
                        <div className="bg-sky-600 text-white p-1.5 rounded-lg shrink-0">
                            <Satellite size={16} />
                        </div>
                        <div className="min-w-0">
                            <h1 className="text-xs sm:text-sm font-black text-slate-900 leading-tight truncate">
                                {t.title}
                            </h1>
                            <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">
                                {corridor?.name?.[lang] || t.subtitle}
                            </p>
                        </div>
                    </div>
                </div>

                <div className="pointer-events-auto shrink-0 flex items-center gap-1.5 sm:gap-2">
                    {activeAcquisition && (
                        <div
                            title={activeAcquisition.tooltip}
                            className="hidden sm:flex items-center gap-1.5 bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-sm rounded-full px-3 py-1.5 text-[11px] font-semibold text-slate-700"
                        >
                            <Clock size={13} className="text-sky-600 shrink-0" />
                            <span className="font-mono whitespace-nowrap">
                                {activeAcquisition.pillText}
                            </span>
                        </div>
                    )}
                    <button
                        type="button"
                        disabled={!corridor || months.length === 0 || isExporting}
                        onClick={() => {
                            setIsPlaying(false);
                            setExportError('');
                            setExportMode((m) => !m);
                        }}
                        className={`px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer border disabled:opacity-40 disabled:cursor-not-allowed ${
                            exportMode
                                ? 'bg-sky-600 text-white border-sky-600'
                                : 'bg-white/95 hover:bg-white text-slate-700 border-slate-200'
                        }`}
                    >
                        <Film size={14} />
                        <span className="hidden xs:inline sm:inline">{t.exportBtn}</span>
                    </button>
                    <button
                        type="button"
                        disabled={isExporting}
                        onClick={() => setLang((l) => (l === 'pt' ? 'en' : 'pt'))}
                        className="bg-white/95 hover:bg-white backdrop-blur-md border border-slate-200 text-slate-700 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                        <Globe size={14} />
                        {lang === 'pt' ? 'EN' : 'PT'}
                    </button>
                </div>
            </div>

            {/* Loading / Error / Empty Months Banner */}
            {!corridor && !loadError && (
                <div className="absolute top-20 left-1/2 -translate-x-1/2 z-20 bg-white/95 backdrop-blur-md border border-slate-200 shadow-lg rounded-full px-4 py-2 text-xs font-semibold text-slate-700">
                    {t.loading}
                </div>
            )}

            {loadError && (
                <div className="absolute top-20 left-1/2 -translate-x-1/2 z-20 max-w-md bg-red-50 border border-red-200 shadow-lg rounded-xl px-4 py-3 text-xs text-red-700">
                    <div className="font-bold mb-0.5">{t.loadError}</div>
                    <div className="font-mono text-[11px]">{loadError}</div>
                </div>
            )}

            {corridor && months.length === 0 && (
                <div className="absolute top-20 left-1/2 -translate-x-1/2 z-20 max-w-xl w-[calc(100%-2rem)] bg-white/95 backdrop-blur-md border border-amber-200 shadow-lg rounded-xl px-4 py-2.5 text-xs text-slate-700">
                    <div className="font-bold text-amber-800">{t.emptyMonthsTitle}</div>
                    <div className="text-[11px] text-slate-600 mt-0.5">{t.emptyMonthsHint}</div>
                </div>
            )}

            {/* Square Export Viewfinder Overlay */}
            {corridor && exportMode && (
                <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
                    <div
                        ref={squareViewportRef}
                        style={{
                            left: squareBox.left,
                            top: squareBox.top,
                            width: squareBox.size,
                            height: squareBox.size,
                            boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.56)'
                        }}
                        className="absolute rounded-xl border-2 border-white/85"
                    >
                        {/* Corner framing marks */}
                        <span className="absolute -top-0.5 -left-0.5 w-4 h-4 border-t-4 border-l-4 border-sky-400 rounded-tl-lg" />
                        <span className="absolute -top-0.5 -right-0.5 w-4 h-4 border-t-4 border-r-4 border-sky-400 rounded-tr-lg" />
                        <span className="absolute -bottom-0.5 -left-0.5 w-4 h-4 border-b-4 border-l-4 border-sky-400 rounded-bl-lg" />
                        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 border-b-4 border-r-4 border-sky-400 rounded-br-lg" />

                        {/* Live month + PK overlay preview */}
                        <div
                            style={{ fontFamily: '"Atkinson Hyperlegible Mono", ui-monospace, monospace' }}
                            className="absolute top-2.5 left-2.5 bg-slate-900/80 text-white border border-white/20 rounded-full px-2.5 py-1 text-[11px] font-bold"
                        >
                            {activeAcquisition?.exportDate || activeMonth || '—'} · PK {previewPk.toFixed(1)} km
                        </div>

                        {!isExporting && (
                            <div className="absolute top-2.5 right-2.5 bg-slate-900/70 text-white/95 rounded-full px-2.5 py-1 text-[10px] font-semibold">
                                {t.exportHint}
                            </div>
                        )}

                        {/* Bottom-right live watermark preview */}
                        <div className="absolute bottom-2.5 right-2.5 bg-slate-900/80 text-slate-50 border border-white/20 rounded-lg px-2 py-1 text-[10px] font-semibold">
                            {WATERMARK_URL}
                        </div>
                    </div>
                </div>
            )}

            {/* Bottom Synchronized Control Dock OR Export Dock */}
            {corridor && !exportMode && (
                <div
                    ref={bottomPanelRef}
                    className="touch-auto absolute bottom-3 left-3 right-3 sm:bottom-4 sm:left-4 sm:right-4 md:left-6 md:right-auto md:w-[680px] z-20 bg-white/95 backdrop-blur-md border border-slate-300/80 ring-1 ring-slate-900/5 shadow-2xl rounded-2xl p-4 space-y-3.5"
                >
                    {/* 1. Kilometer Slider + Clickable POI Dots */}
                    <div>
                        <div className="flex items-center justify-between text-xs mb-1.5">
                            <span className="font-bold text-slate-700 flex items-center gap-1.5">
                                <MapPin size={13} className="text-sky-600" />
                                {t.pkLabel}
                            </span>
                            <span className="font-mono font-bold text-slate-900">
                                PK {pk.toFixed(1)} / {maxPk.toFixed(1)} km
                            </span>
                        </div>

                        <div className="relative pt-1 pb-4">
                            <input
                                type="range"
                                min={0}
                                max={maxPk}
                                step={0.1}
                                value={pk}
                                onChange={(e) => handlePkChange(Number(e.target.value), false)}
                                aria-label={t.pkLabel}
                                className="w-full accent-sky-600 cursor-pointer"
                            />
                            {/* Clickable POI track dots */}
                            <div className="relative h-4 mt-0.5">
                                {corridor.pois
                                    .filter((poi) => poi.featured !== false)
                                    .map((poi) => {
                                    const pct = maxPk > 0 ? (poi.pk / maxPk) * 100 : 0;
                                    const isSelected = activePoiId === poi.id;
                                    return (
                                        <button
                                            key={poi.id}
                                            type="button"
                                            onClick={() => handlePoiSelect(poi)}
                                            title={`${poi.label[lang] || poi.label.en} (PK ${poi.pk.toFixed(1)})`}
                                            style={{
                                                left: `${pct}%`,
                                                backgroundColor:
                                                    POI_KIND_COLORS[poi.kind] || '#0f172a'
                                            }}
                                            className={`absolute -translate-x-1/2 top-0.5 rounded-full border-2 border-white shadow transition-transform cursor-pointer ${
                                                isSelected
                                                    ? 'w-3.5 h-3.5 ring-2 ring-amber-400 scale-125 z-10'
                                                    : 'w-2.5 h-2.5 hover:scale-125'
                                            }`}
                                        />
                                    );
                                })}
                            </div>
                            <div className="flex items-center justify-between text-[10px] font-semibold text-slate-600 mt-0.5 gap-2">
                                <span>Porto-Campanhã (0.0)</span>
                                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={showRailLine}
                                        onChange={(e) => setShowRailLine(e.target.checked)}
                                        className="rounded border-slate-300 accent-sky-600 cursor-pointer"
                                    />
                                    <span>{t.showRailLine}</span>
                                </label>
                                <span>Oiã ({maxPk.toFixed(1)} km)</span>
                            </div>
                        </div>
                    </div>

                    {/* 2 & 3. Date Slider + Zoom Slider */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1 border-t border-slate-200">
                        {/* Date Slider + Timelapse + Baseline Compare */}
                        <div className="sm:col-span-8 space-y-2">
                            <div className="flex items-center justify-between text-xs">
                                <span className="font-bold text-slate-700">{t.dateLabel}</span>
                                <span
                                    title={activeAcquisition?.tooltip}
                                    className="font-mono font-bold text-slate-900"
                                >
                                    {activeAcquisition?.compactText || activeMonth || '—'}
                                </span>
                            </div>

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={months.length <= 1}
                                    onClick={() => setIsPlaying((p) => !p)}
                                    title={isPlaying ? t.pause : t.play}
                                    className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-slate-700 cursor-pointer disabled:cursor-not-allowed"
                                >
                                    {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                                </button>

                                <input
                                    type="range"
                                    min={0}
                                    max={Math.max(0, months.length - 1)}
                                    step={1}
                                    disabled={months.length <= 1}
                                    value={selectedMonthIdx}
                                    onChange={(e) => {
                                        setIsPlaying(false);
                                        setSelectedMonthIdx(Number(e.target.value));
                                    }}
                                    aria-label={t.dateLabel}
                                    className="flex-1 accent-sky-600 cursor-pointer disabled:opacity-40"
                                />

                                <button
                                    type="button"
                                    disabled={months.length < 2}
                                    onClick={() => setCompareMode((c) => !c)}
                                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                        compareMode
                                            ? 'bg-sky-600 text-white border-sky-600'
                                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                    <SlidersHorizontal size={12} />
                                    {t.compare}
                                </button>
                            </div>

                            {compareMode && months.length >= 2 && (
                                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-[11px]">
                                    <span className="font-semibold text-slate-600">
                                        {t.baseline}:
                                    </span>
                                    <select
                                        value={baselineMonth}
                                        onChange={(e) => setBaselineMonth(e.target.value)}
                                        className="bg-white border border-slate-200 rounded px-1.5 py-0.5 font-mono text-[11px]"
                                    >
                                        {months.map((m) => (
                                            <option key={m.month} value={m.month}>
                                                {formatAcquisitionDisplay(m, lang)?.exportDate || m.month}
                                            </option>
                                        ))}
                                    </select>
                                    <input
                                        type="range"
                                        min={0}
                                        max={1}
                                        step={0.05}
                                        value={compareMix}
                                        onChange={(e) => setCompareMix(Number(e.target.value))}
                                        aria-label={t.compare}
                                        className="flex-1 accent-sky-600"
                                    />
                                    <span className="font-mono text-slate-700 w-10 text-right">
                                        {Math.round(compareMix * 100)}%
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Zoom Slider */}
                        <div className="sm:col-span-4 space-y-2">
                            <div className="flex items-center justify-between text-xs">
                                <span className="font-bold text-slate-700 flex items-center gap-1">
                                    <ZoomIn size={13} className="text-sky-600" />
                                    {t.zoomLabel}
                                </span>
                                <span className="font-mono font-bold text-slate-900">
                                    z{zoom.toFixed(1)}
                                </span>
                            </div>
                            <input
                                type="range"
                                min={10}
                                max={16}
                                step={0.1}
                                value={zoom}
                                onChange={(e) => handleZoomChange(Number(e.target.value))}
                                aria-label={t.zoomLabel}
                                className="w-full accent-sky-600 cursor-pointer"
                            />
                            <div className="flex justify-between text-[10px] font-semibold text-slate-600">
                                <span>z10</span>
                                <span>{lang === 'pt' ? 'z13 (edifícios)' : 'z13 (buildings)'}</span>
                                <span>z16</span>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {corridor && exportMode && (
                <div
                    ref={bottomPanelRef}
                    className="touch-auto absolute bottom-3 left-3 right-3 sm:bottom-4 sm:left-4 sm:right-4 md:left-6 md:right-auto md:w-[540px] z-20 bg-white/95 backdrop-blur-md border border-slate-300/80 ring-1 ring-slate-900/5 shadow-2xl rounded-2xl p-3.5 sm:p-4 space-y-3"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                disabled={isExporting || zoom <= 10}
                                onClick={() => handleZoomChange(zoom - 0.5)}
                                aria-label="Zoom out"
                                className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-slate-700 cursor-pointer"
                            >
                                <Minus size={13} />
                            </button>
                            <span className="font-mono font-bold text-slate-900 px-1">
                                z{zoom.toFixed(1)}
                            </span>
                            <button
                                type="button"
                                disabled={isExporting || zoom >= 16}
                                onClick={() => handleZoomChange(zoom + 0.5)}
                                aria-label="Zoom in"
                                className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-slate-700 cursor-pointer"
                            >
                                <Plus size={13} />
                            </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    disabled={isExporting}
                                    checked={showRailLine}
                                    onChange={(e) => setShowRailLine(e.target.checked)}
                                    className="rounded border-slate-300 accent-sky-600 cursor-pointer"
                                />
                                <span>{t.showRailLine}</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    disabled={isExporting}
                                    checked={showExportLocations}
                                    onChange={(e) => setShowExportLocations(e.target.checked)}
                                    className="rounded border-slate-300 accent-sky-600 cursor-pointer"
                                />
                                <span>{t.showExportLocations}</span>
                            </label>
                        </div>

                        <div className="flex items-center gap-1">
                            <span className="text-[11px] font-semibold text-slate-500 mr-1">
                                {t.exportSpeed}:
                            </span>
                            {[600, 1000, 1500].map((ms) => (
                                <button
                                    key={ms}
                                    type="button"
                                    disabled={isExporting}
                                    onClick={() => setExportSpeedMs(ms)}
                                    className={`px-2 py-0.5 rounded-md border text-[11px] font-mono font-bold cursor-pointer ${
                                        exportSpeedMs === ms
                                            ? 'bg-slate-900 text-white border-slate-900'
                                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                    {(ms / 1000).toFixed(1)}s
                                </button>
                            ))}
                        </div>
                    </div>

                    {(exportStatus || exportError || lastExport) && (
                        <div className="text-[11px] rounded-xl px-3 py-2 bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                            {exportStatus && (
                                <span className="font-semibold text-sky-700">{exportStatus}</span>
                            )}
                            {exportError && (
                                <span className="font-semibold text-red-600">{exportError}</span>
                            )}
                            {!exportStatus && !exportError && lastExport && (
                                <>
                                    <span className="font-semibold text-emerald-700">
                                        {t.exportReady} {lastExport.kind}
                                    </span>
                                    <a
                                        href={lastExport.url}
                                        download={lastExport.filename}
                                        className="inline-flex items-center gap-1 font-bold text-sky-700 hover:underline"
                                    >
                                        <Download size={12} />
                                        {t.exportDownloadAgain}
                                    </a>
                                </>
                            )}
                        </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            disabled={isExporting}
                            onClick={() => runExport('gif')}
                            className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-1.5 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold px-3 py-2 rounded-xl shadow-sm cursor-pointer transition-colors"
                        >
                            <Download size={14} />
                            {t.exportGif} (540px)
                        </button>

                        <button
                            type="button"
                            disabled={isExporting || !videoSupport}
                            title={!videoSupport ? t.exportVideoUnsupported : undefined}
                            onClick={() => runExport('video')}
                            className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-bold px-3 py-2 rounded-xl shadow-sm cursor-pointer transition-colors"
                        >
                            <Film size={14} />
                            {t.exportVideo} ({videoSupport ? videoSupport.ext.toUpperCase() : '—'})
                        </button>

                        <button
                            type="button"
                            disabled={isExporting}
                            onClick={() => setExportMode(false)}
                            className="inline-flex items-center justify-center gap-1 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 text-xs font-bold px-3 py-2 rounded-xl cursor-pointer transition-colors"
                        >
                            <X size={14} />
                            {t.exportClose}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

export default ProgressViewer;
