import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
    formatAcquisitionDisplay,
    validateSatelliteCorridor,
    validateSatelliteManifest
} from './satelliteSchema.js';
import {
    OPENFREEMAP_GLYPHS_URL,
    OPENFREEMAP_SOURCE_URL,
    PORTUGAL_MAX_BOUNDS,
    SATELLITE_INSERT_BEFORE_LAYER,
    createPortugalBasemapStyle
} from './portugalBasemapStyle.js';
import { createSatelliteMonthLru } from './satelliteLru.js';
import {
    applyCorridorDitherMask,
    computeCorridorAlpha,
    lineStringToMercatorSegments,
    lonLatToTileXY,
    packTilesToPMTiles,
    tileToMercatorBounds,
    verifyPMTilesBuffer
} from '../../scripts/satellite/dither-and-pack.mjs';
import { selectBestOverpass } from '../../scripts/satellite/fetch-month.mjs';

describe('satelliteSchema & live generated artifacts', () => {
    it('validates the live generated manifest.json and corridor-ppp1.json', async () => {
        const manifestRaw = JSON.parse(
            await fs.readFile(path.resolve('public/data/satellite/manifest.json'), 'utf8')
        );
        const corridorRaw = JSON.parse(
            await fs.readFile(path.resolve('public/data/satellite/corridor-ppp1.json'), 'utf8')
        );

        const mRes = validateSatelliteManifest(manifestRaw);
        expect(mRes.errors).toEqual([]);
        expect(mRes.success).toBe(true);

        const cRes = validateSatelliteCorridor(corridorRaw);
        expect(cRes.errors).toEqual([]);
        expect(cRes.success).toBe(true);
        expect(corridorRaw.direction).toBe('north-to-south');
        expect(corridorRaw.totalLengthKm).toBeGreaterThan(68);
        expect(corridorRaw.totalLengthKm).toBeLessThan(75);
        expect(corridorRaw.connections?.features?.length).toBeGreaterThanOrEqual(2);
        expect(
            corridorRaw.pois.filter((p) => p.kind === 'bridge' || p.kind === 'viaduct').length
        ).toBeGreaterThanOrEqual(30);
        const aveiroLn = corridorRaw.pois.find((p) => p.id === 'ligacao-aveiro-ln');
        expect(aveiroLn?.branch).toBe('st6');
        expect(corridorRaw.pois.some((p) => p.id === 'campanha')).toBe(true);
        expect(corridorRaw.pois.at(-1).id).toBe('oia');

        expect(manifestRaw.months.length).toBeGreaterThan(0);
        for (const m of manifestRaw.months) {
            expect(typeof m.acquisitionAt).toBe('string');
            expect(Number.isNaN(Date.parse(m.acquisitionAt))).toBe(false);
            expect(['single-pass', 'monthly-composite']).toContain(m.acquisitionMode);
            const refDay = m.acquisitionFrom
                ? Number(m.acquisitionFrom.slice(8, 10))
                : new Date(m.acquisitionAt).getUTCDate();
            expect(refDay).toBeGreaterThanOrEqual(17);
        }
    });

    it('rejects unsorted/duplicate months, invalid YYYY-MM, and out-of-range POI PKs', () => {
        const invalidManifest = {
            version: 1,
            updatedAt: '2026-09-01T00:00:00Z',
            defaultCorridorId: 'missing',
            corridors: [
                {
                    id: 'ppp1',
                    name: { pt: 'PPP1', en: 'PPP1' },
                    corridorUrl: 'corridor-ppp1.json',
                    direction: 'north-to-south',
                    totalLengthKm: 71.1,
                    bounds: [-8.7, 40.5, -8.5, 41.2],
                    minZoom: 11,
                    maxZoom: 14,
                    pois: [
                        {
                            id: 'bad-poi',
                            kind: 'station',
                            pk: 99,
                            coordinates: [-8.58, 41.15],
                            label: { pt: 'Fora', en: 'Out' }
                        }
                    ]
                }
            ],
            months: [
                {
                    month: '2026-10',
                    url: 'months/2026-10.pmtiles',
                    sizeBytes: 1000,
                    tileCount: 10,
                    generatedAt: '2026-10-01T00:00:00Z'
                },
                {
                    month: '2026-09',
                    url: 'months/2026-09.pmtiles',
                    sizeBytes: 1000,
                    tileCount: 10,
                    generatedAt: '2026-09-01T00:00:00Z'
                },
                {
                    month: '2026-09',
                    url: 'months/2026-09.pmtiles',
                    sizeBytes: 1000,
                    tileCount: 10,
                    generatedAt: '2026-09-01T00:00:00Z'
                }
            ]
        };

        const res = validateSatelliteManifest(invalidManifest);
        expect(res.success).toBe(false);
        expect(res.errors.some((e) => e.includes('defaultCorridorId'))).toBe(true);
        expect(res.errors.some((e) => e.includes('exceeds corridor length'))).toBe(true);
        expect(res.errors.some((e) => e.includes('sorted ascending'))).toBe(true);
        expect(res.errors.some((e) => e.includes('duplicate month'))).toBe(true);
    });
});

describe('createPortugalBasemapStyle', () => {
    it('builds OpenFreeMap Portugal style with water, transportation, place, and building minzoom 13', () => {
        const style = createPortugalBasemapStyle();
        expect(style.version).toBe(8);
        expect(style.glyphs).toBe(OPENFREEMAP_GLYPHS_URL);
        expect(style.sources.openfreemap.url).toBe(OPENFREEMAP_SOURCE_URL);

        const layerMap = new Map(style.layers.map((l) => [l.id, l]));
        expect(layerMap.has(SATELLITE_INSERT_BEFORE_LAYER)).toBe(true);
        expect(layerMap.get('basemap-water')['source-layer']).toBe('water');
        expect(layerMap.get('basemap-waterway')['source-layer']).toBe('waterway');
        expect(layerMap.get('basemap-rail-conventional')['source-layer']).toBe('transportation');

        const buildingFill = layerMap.get('basemap-building-fill');
        expect(buildingFill['source-layer']).toBe('building');
        expect(buildingFill.minzoom).toBe(13);

        expect(PORTUGAL_MAX_BOUNDS[0][0]).toBeLessThan(PORTUGAL_MAX_BOUNDS[1][0]);
        expect(PORTUGAL_MAX_BOUNDS[0][1]).toBeLessThan(PORTUGAL_MAX_BOUNDS[1][1]);
    });
});

describe('createSatelliteMonthLru', () => {
    it('enforces max 3 active months and respects pinned baseline month', () => {
        const lru = createSatelliteMonthLru(3);
        expect(lru.touch('2026-09')).toEqual({
            added: true,
            evicted: [],
            active: ['2026-09']
        });
        expect(lru.touch('2026-10')).toEqual({
            added: true,
            evicted: [],
            active: ['2026-09', '2026-10']
        });
        expect(lru.touch('2026-11')).toEqual({
            added: true,
            evicted: [],
            active: ['2026-09', '2026-10', '2026-11']
        });

        // 4th month evicts oldest unpinned (2026-09)
        const fourth = lru.touch('2026-12');
        expect(fourth.evicted).toEqual(['2026-09']);
        expect(fourth.active).toEqual(['2026-10', '2026-11', '2026-12']);

        // Pinning 2026-10 preserves it and evicts 2026-11 instead
        const fifth = lru.touch('2027-01', ['2026-10']);
        expect(fifth.evicted).toEqual(['2026-11']);
        expect(fifth.active).toEqual(['2026-10', '2026-12', '2027-01']);
    });
});

describe('Bayer ordered dither & PMTiles packing', () => {
    it('computes solid alpha <= 550m, transparent > 800m, and mixed 0/255 dither in 550..800m', () => {
        expect(computeCorridorAlpha(0, 0, 0)).toBe(255);
        expect(computeCorridorAlpha(550, 2, 3)).toBe(255);
        expect(computeCorridorAlpha(801, 0, 0)).toBe(0);

        const midValues = new Set();
        for (let y = 0; y < 4; y += 1) {
            for (let x = 0; x < 4; x += 1) {
                midValues.add(computeCorridorAlpha(675, x, y));
            }
        }
        expect(midValues.has(0)).toBe(true);
        expect(midValues.has(255)).toBe(true);
    });

    it('dithers an RGBA tile and roundtrips through PMTiles archive verification', async () => {
        const z = 14;
        const midLon = -8.584;
        const midLat = 41.15;
        const [x, y] = lonLatToTileXY(midLon, midLat, z);
        const [minX, minY, maxX, maxY] = tileToMercatorBounds(z, x, y);
        const segs = lineStringToMercatorSegments([
            [midLon, midLat - 0.01],
            [midLon, midLat + 0.01]
        ]);
        expect(minX).toBeLessThan(maxX);
        expect(minY).toBeLessThan(maxY);

        const rgba = new Uint8Array(256 * 256 * 4);
        for (let i = 0; i < rgba.length; i += 4) {
            rgba[i] = 120;
            rgba[i + 1] = 140;
            rgba[i + 2] = 110;
            rgba[i + 3] = 255;
        }

        const { buffer: masked, opaquePixels } = applyCorridorDitherMask(
            rgba,
            256,
            256,
            z,
            x,
            y,
            segs
        );
        expect(opaquePixels).toBeGreaterThan(0);

        const webp = await sharp(masked, { raw: { width: 256, height: 256, channels: 4 } })
            .webp({ quality: 80, alphaQuality: 85 })
            .toBuffer();

        const pmtilesBuf = await packTilesToPMTiles([{ z, x, y, data: webp }], {
            bounds: [-8.65, 41.1, -8.55, 41.2],
            center: [-8.584, 41.15, z],
            metadata: { name: 'test-corridor' }
        });

        const header = await verifyPMTilesBuffer(pmtilesBuf, [[z, x, y]]);
        expect(header.minZoom).toBe(z);
        expect(header.maxZoom).toBe(z);
    });
});

describe('selectBestOverpass & acquisition timestamp formatting', () => {
    it('selects a clear single overpass with tight UTC time window and separates nearby satellites', () => {
        const features = [
            // Early cloudy pass across both tiles
            {
                id: 'S2B_MSIL2A_20260903T113959_T29TNF',
                properties: {
                    datetime: '2026-09-03T11:39:59Z',
                    platform: 'sentinel-2b',
                    's2:mgrs_tile': '29TNF',
                    'eo:cloud_cover': 42
                }
            },
            {
                id: 'S2B_MSIL2A_20260903T114013_T29TNE',
                properties: {
                    datetime: '2026-09-03T11:40:13Z',
                    platform: 'sentinel-2b',
                    's2:mgrs_tile': '29TNE',
                    'eo:cloud_cover': 15
                }
            },
            // Same day morning pass on 2B (clear)
            {
                id: 'S2B_MSIL2A_20260920T112959_T29TNF',
                properties: {
                    datetime: '2026-09-20T11:29:59Z',
                    platform: 'sentinel-2b',
                    's2:mgrs_tile': '29TNF',
                    'eo:cloud_cover': 0
                }
            },
            {
                id: 'S2B_MSIL2A_20260920T113013_T29TNE',
                properties: {
                    datetime: '2026-09-20T11:30:13Z',
                    platform: 'sentinel-2b',
                    's2:mgrs_tile': '29TNE',
                    'eo:cloud_cover': 0
                }
            },
            // Same day 10 min later on 2A (also 0% clear, newer -> preferred)
            {
                id: 'S2A_MSIL2A_20260920T114009_T29TNF',
                properties: {
                    datetime: '2026-09-20T11:40:09Z',
                    platform: 'sentinel-2a',
                    's2:mgrs_tile': '29TNF',
                    'eo:cloud_cover': 0
                }
            },
            {
                id: 'S2A_MSIL2A_20260920T114024_T29TNE',
                properties: {
                    datetime: '2026-09-20T11:40:24Z',
                    platform: 'sentinel-2a',
                    's2:mgrs_tile': '29TNE',
                    'eo:cloud_cover': 0
                }
            }
        ];

        const res = selectBestOverpass(features, { minDay: 1 });
        expect(res.acquisitionMode).toBe('single-pass');
        expect(res.acquisitionAt).toBe('2026-09-20T11:40:09Z');
        expect(res.platform).toBe('sentinel-2a');
        expect(res.cloudCoverPct).toBe(0);
        expect(res.passCount).toBe(3);
        expect(res.fetchDateRange).toEqual({
            from: '2026-09-20T11:39:09Z',
            to: '2026-09-20T11:41:24Z'
        });
    });

    it('prefers the latest good-visibility pass in a month over an earlier clearer pass', () => {
        const features = [
            // Earlier 0% cloud pass
            {
                properties: {
                    datetime: '2026-10-08T11:39:57Z',
                    platform: 'sentinel-2c',
                    's2:mgrs_tile': '29TNF',
                    'eo:cloud_cover': 0
                }
            },
            {
                properties: {
                    datetime: '2026-10-08T11:40:12Z',
                    platform: 'sentinel-2c',
                    's2:mgrs_tile': '29TNE',
                    'eo:cloud_cover': 0.5
                }
            },
            // Later good-visibility pass (<= 5% max cloud)
            {
                properties: {
                    datetime: '2026-10-23T11:39:56Z',
                    platform: 'sentinel-2b',
                    's2:mgrs_tile': '29TNF',
                    'eo:cloud_cover': 4.8
                }
            },
            {
                properties: {
                    datetime: '2026-10-23T11:40:10Z',
                    platform: 'sentinel-2b',
                    's2:mgrs_tile': '29TNE',
                    'eo:cloud_cover': 4.0
                }
            },
            // Even later cloudy pass (20% cloud -> ignored for single-pass)
            {
                properties: {
                    datetime: '2026-10-28T11:40:00Z',
                    platform: 'sentinel-2a',
                    's2:mgrs_tile': '29TNF',
                    'eo:cloud_cover': 20
                }
            },
            {
                properties: {
                    datetime: '2026-10-28T11:40:14Z',
                    platform: 'sentinel-2a',
                    's2:mgrs_tile': '29TNE',
                    'eo:cloud_cover': 18
                }
            }
        ];

        const res = selectBestOverpass(features, { minDay: 1 });
        expect(res.acquisitionMode).toBe('single-pass');
        expect(res.acquisitionAt).toBe('2026-10-23T11:39:56Z');
        expect(res.platform).toBe('sentinel-2b');
        expect(res.cloudCoverPct).toBe(4.4);
    });

    it('falls back to monthly-composite when all passes exceed single-pass cloud threshold', () => {
        const features = [
            {
                properties: {
                    datetime: '2026-12-05T11:40:00Z',
                    platform: 'sentinel-2a',
                    's2:mgrs_tile': '29TNF',
                    'eo:cloud_cover': 18
                }
            },
            {
                properties: {
                    datetime: '2026-12-05T11:40:14Z',
                    platform: 'sentinel-2a',
                    's2:mgrs_tile': '29TNE',
                    'eo:cloud_cover': 22
                }
            }
        ];

        const res = selectBestOverpass(features, { minDay: 1 });
        expect(res.acquisitionMode).toBe('monthly-composite');
        expect(res.acquisitionAt).toBe('2026-12-05T11:40:00Z');
        expect(res.cloudCoverPct).toBe(20);
        expect(res.fetchDateRange).toBeNull();
    });

    it('enforces minDay = 17 and uses dailyCorridorCloudMap over tile-wide cloud cover', () => {
        const features = [
            // Early Nov 4 0% pass (must be ignored under default minDay = 17)
            {
                properties: {
                    datetime: '2026-09-04T11:30:00Z',
                    platform: 'sentinel-2c',
                    's2:mgrs_tile': '29TNF',
                    'eo:cloud_cover': 0
                }
            },
            {
                properties: {
                    datetime: '2026-09-04T11:30:14Z',
                    platform: 'sentinel-2c',
                    's2:mgrs_tile': '29TNE',
                    'eo:cloud_cover': 0
                }
            },
            // Day 20 tile-clear pass
            {
                properties: {
                    datetime: '2026-09-20T11:40:09Z',
                    platform: 'sentinel-2a',
                    's2:mgrs_tile': '29TNF',
                    'eo:cloud_cover': 0
                }
            },
            {
                properties: {
                    datetime: '2026-09-20T11:40:24Z',
                    platform: 'sentinel-2a',
                    's2:mgrs_tile': '29TNE',
                    'eo:cloud_cover': 0
                }
            },
            // Day 25 inland clouds (30.7% tile cloud), but 0% over the corridor polygon
            {
                properties: {
                    datetime: '2026-09-25T11:30:00Z',
                    platform: 'sentinel-2c',
                    's2:mgrs_tile': '29TNF',
                    'eo:cloud_cover': 3.2
                }
            },
            {
                properties: {
                    datetime: '2026-09-25T11:30:15Z',
                    platform: 'sentinel-2c',
                    's2:mgrs_tile': '29TNE',
                    'eo:cloud_cover': 30.7
                }
            }
        ];

        const dailyCorridorCloudMap = new Map([
            ['2026-09-20', 0],
            ['2026-09-25', 0]
        ]);

        const res = selectBestOverpass(features, { minDay: 17, dailyCorridorCloudMap });
        expect(res.acquisitionMode).toBe('single-pass');
        expect(res.acquisitionAt).toBe('2026-09-25T11:30:00Z');
        expect(res.platform).toBe('sentinel-2c');
        expect(res.cloudCoverPct).toBe(0);

        // If only early Nov 4 exists below minDay, returns null acquisitionAt
        const earlyOnly = selectBestOverpass(features.slice(0, 2), { minDay: 17 });
        expect(earlyOnly.acquisitionMode).toBe('monthly-composite');
        expect(earlyOnly.acquisitionAt).toBeNull();
    });

    it('formats single-pass and monthly-composite timestamps (and day ranges) in PT and EN', () => {
        const singlePt = formatAcquisitionDisplay(
            {
                month: '2026-09',
                acquisitionAt: '2026-09-20T11:40:09Z',
                acquisitionMode: 'single-pass',
                cloudCoverPct: 0,
                platform: 'sentinel-2a'
            },
            'pt'
        );
        expect(singlePt.pillText).toContain('11:40 UTC');
        expect(singlePt.pillText).toContain('2026');
        expect(singlePt.compactText).toBe('2026-09-20 · 11:40 UTC');
        expect(singlePt.exportDate).toBe('2026-09-20');
        expect(singlePt.tooltip).toContain('Sentinel-2A');

        const compositeRangePt = formatAcquisitionDisplay(
            {
                month: '2026-11',
                acquisitionAt: '2026-11-19T11:40:01Z',
                acquisitionFrom: '2026-11-17',
                acquisitionTo: '2026-11-30',
                acquisitionMode: 'monthly-composite',
                cloudCoverPct: 1.7,
                platform: 'sentinel-2a',
                passCount: 7
            },
            'pt'
        );
        expect(compositeRangePt.pillText).toContain('17–30');
        expect(compositeRangePt.pillText).toContain('2026');
        expect(compositeRangePt.compactText).toBe('2026-11-17..30');
        expect(compositeRangePt.exportDate).toBe('2026-11-XX');
        expect(compositeRangePt.tooltip).toContain('7 passagens');

        const compositeEn = formatAcquisitionDisplay(
            {
                month: '2026-12',
                acquisitionAt: '2026-12-05T11:40:00Z',
                acquisitionMode: 'monthly-composite',
                cloudCoverPct: 20,
                platform: 'sentinel-2c',
                passCount: 4
            },
            'en'
        );
        expect(compositeEn.pillText).toBe('2026-12 · Composite');
        expect(compositeEn.compactText).toBe('2026-12 (composite)');
        expect(compositeEn.exportDate).toBe('2026-12-XX');
        expect(compositeEn.tooltip).toContain('4 passes');
        expect(compositeEn.tooltip).toContain('Sentinel-2C');

        const fallback = formatAcquisitionDisplay({ month: '2027-01' }, 'pt');
        expect(fallback.exportDate).toBe('2027-01-XX');
    });
});
