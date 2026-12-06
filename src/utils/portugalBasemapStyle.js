export const PORTUGAL_MAX_BOUNDS = [
    [-10.2, 36.6],
    [-5.8, 42.4]
];

export const OPENFREEMAP_SOURCE_URL = 'https://tiles.openfreemap.org/planet';
export const OPENFREEMAP_GLYPHS_URL =
    'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

/**
 * First place-label layer in the minimalist Portugal basemap.
 * Satellite raster layers are inserted directly beneath it so town labels
 * and the AV corridor overlays remain crisp on top of the imagery.
 */
export const SATELLITE_INSERT_BEFORE_LAYER = 'basemap-place-suburb';

const PLACE_NAME_EXPR = [
    'coalesce',
    ['get', 'name:pt'],
    ['get', 'name:latin'],
    ['get', 'name']
];

export function createPortugalBasemapStyle() {
    return {
        version: 8,
        name: 'Minimalist Portugal AV Basemap',
        glyphs: OPENFREEMAP_GLYPHS_URL,
        sources: {
            openfreemap: {
                type: 'vector',
                url: OPENFREEMAP_SOURCE_URL
            }
        },
        layers: [
            {
                id: 'basemap-background',
                type: 'background',
                paint: {
                    'background-color': '#f4f3ef'
                }
            },
            {
                id: 'basemap-water',
                type: 'fill',
                source: 'openfreemap',
                'source-layer': 'water',
                filter: ['!=', ['get', 'intermittent'], 1],
                paint: {
                    'fill-color': '#d6e4f0'
                }
            },
            {
                id: 'basemap-waterway',
                type: 'line',
                source: 'openfreemap',
                'source-layer': 'waterway',
                paint: {
                    'line-color': '#b8d1e5',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 2.2]
                }
            },
            {
                id: 'basemap-building-fill',
                type: 'fill',
                source: 'openfreemap',
                'source-layer': 'building',
                minzoom: 13,
                paint: {
                    'fill-color': '#e6e2da',
                    'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.45, 15, 0.85]
                }
            },
            {
                id: 'basemap-building-outline',
                type: 'line',
                source: 'openfreemap',
                'source-layer': 'building',
                minzoom: 14,
                paint: {
                    'line-color': '#cfc8bc',
                    'line-width': 0.6
                }
            },
            {
                id: 'basemap-roads-minor',
                type: 'line',
                source: 'openfreemap',
                'source-layer': 'transportation',
                minzoom: 12,
                filter: [
                    'in',
                    ['get', 'class'],
                    ['literal', ['tertiary', 'minor', 'service']]
                ],
                layout: {
                    'line-cap': 'round',
                    'line-join': 'round'
                },
                paint: {
                    'line-color': '#e2e0d8',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 16, 2.4]
                }
            },
            {
                id: 'basemap-roads-major',
                type: 'line',
                source: 'openfreemap',
                'source-layer': 'transportation',
                filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary']]],
                layout: {
                    'line-cap': 'round',
                    'line-join': 'round'
                },
                paint: {
                    'line-color': '#d8d5cc',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.9, 15, 3.2]
                }
            },
            {
                id: 'basemap-roads-highway',
                type: 'line',
                source: 'openfreemap',
                'source-layer': 'transportation',
                filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]],
                layout: {
                    'line-cap': 'round',
                    'line-join': 'round'
                },
                paint: {
                    'line-color': '#cfcbc0',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.4, 15, 4.2]
                }
            },
            {
                id: 'basemap-rail-conventional',
                type: 'line',
                source: 'openfreemap',
                'source-layer': 'transportation',
                filter: ['==', ['get', 'class'], 'rail'],
                paint: {
                    'line-color': '#94a3b8',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 15, 2],
                    'line-dasharray': [3, 2]
                }
            },
            {
                id: 'basemap-boundary-country',
                type: 'line',
                source: 'openfreemap',
                'source-layer': 'boundary',
                filter: [
                    'all',
                    ['==', ['get', 'admin_level'], 2],
                    ['!=', ['get', 'maritime'], 1]
                ],
                paint: {
                    'line-color': '#cbd5e1',
                    'line-width': 1.2
                }
            },
            {
                id: 'basemap-place-suburb',
                type: 'symbol',
                source: 'openfreemap',
                'source-layer': 'place',
                minzoom: 12.5,
                filter: ['==', ['get', 'class'], 'suburb'],
                layout: {
                    'text-field': PLACE_NAME_EXPR,
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 11,
                    'text-max-width': 8
                },
                paint: {
                    'text-color': '#64748b',
                    'text-halo-color': '#f8fafc',
                    'text-halo-width': 1.5
                }
            },
            {
                id: 'basemap-place-village',
                type: 'symbol',
                source: 'openfreemap',
                'source-layer': 'place',
                minzoom: 11,
                filter: ['==', ['get', 'class'], 'village'],
                layout: {
                    'text-field': PLACE_NAME_EXPR,
                    'text-font': ['Noto Sans Regular'],
                    'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 14, 12],
                    'text-max-width': 8
                },
                paint: {
                    'text-color': '#475569',
                    'text-halo-color': '#f8fafc',
                    'text-halo-width': 1.6
                }
            },
            {
                id: 'basemap-place-town',
                type: 'symbol',
                source: 'openfreemap',
                'source-layer': 'place',
                filter: ['==', ['get', 'class'], 'town'],
                layout: {
                    'text-field': PLACE_NAME_EXPR,
                    'text-font': ['Noto Sans Bold'],
                    'text-size': ['interpolate', ['linear'], ['zoom'], 10, 11, 14, 14],
                    'text-max-width': 9
                },
                paint: {
                    'text-color': '#334155',
                    'text-halo-color': '#f8fafc',
                    'text-halo-width': 1.8
                }
            },
            {
                id: 'basemap-place-city',
                type: 'symbol',
                source: 'openfreemap',
                'source-layer': 'place',
                filter: ['==', ['get', 'class'], 'city'],
                layout: {
                    'text-field': PLACE_NAME_EXPR,
                    'text-font': ['Noto Sans Bold'],
                    'text-size': ['interpolate', ['linear'], ['zoom'], 10, 13, 14, 17],
                    'text-max-width': 10
                },
                paint: {
                    'text-color': '#0f172a',
                    'text-halo-color': '#f8fafc',
                    'text-halo-width': 2
                }
            }
        ]
    };
}
