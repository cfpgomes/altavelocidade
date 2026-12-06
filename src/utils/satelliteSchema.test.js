import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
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
        expect(corridorRaw.pois[0].id).toBe('campanha');
        expect(corridorRaw.pois.at(-1).id).toBe('oia');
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
