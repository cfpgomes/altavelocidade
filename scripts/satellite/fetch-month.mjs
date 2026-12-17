import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import sharp from 'sharp';
import {
    encodeDitheredTileWebP,
    lineStringToMercatorSegments,
    packTilesToPMTiles,
    tileToMercatorBounds,
    verifyPMTilesBuffer
} from './dither-and-pack.mjs';

const TOKEN_URL =
    'https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token';
const PROCESS_URL = 'https://sh.dataspace.copernicus.eu/api/v1/process';
const CATALOG_URL = 'https://sh.dataspace.copernicus.eu/api/v1/catalog/1.0.0/search';
const STATS_URL = 'https://sh.dataspace.copernicus.eu/api/v1/statistics';
const SINGLE_PASS_MAX_CLOUD_PCT = 5;
const DEFAULT_MIN_DAY = 17;
const MIN_COMPOSITE_CLEAR_PCT = 85;
const TILE_SIZE = 256;
const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

const EVALSCRIPT = `//VERSION=3
function setup() {
  return {
    input: [{ bands: ["B02", "B03", "B04", "SCL", "dataMask"] }],
    output: { bands: 4, sampleType: "UINT8" },
    mosaicking: "ORBIT"
  };
}

function isClear(scl) {
  return scl !== 0 && scl !== 1 && scl !== 3 && scl !== 8 && scl !== 9 && scl !== 10 && scl !== 11;
}

function toneMap(val) {
  var scaled = Math.max(0, val) * 2.5;
  var mapped = scaled / (1 + 0.18 * scaled);
  return Math.min(255, Math.max(0, Math.round(mapped * 255)));
}

function median(arr) {
  arr.sort(function(a, b) { return a - b; });
  var mid = Math.floor(arr.length / 2);
  if (arr.length % 2 === 1) return arr[mid];
  return 0.5 * (arr[mid - 1] + arr[mid]);
}

function evaluatePixel(samples) {
  var clearR = [], clearG = [], clearB = [];
  var bestFallback = null;
  var bestLuma = 999;

  for (var i = 0; i < samples.length; i++) {
    var s = samples[i];
    if (s.dataMask === 0) continue;
    if (isClear(s.SCL)) {
      clearR.push(s.B04);
      clearG.push(s.B03);
      clearB.push(s.B02);
    } else {
      var luma = s.B04 + s.B03 + s.B02;
      if (luma < bestLuma) {
        bestLuma = luma;
        bestFallback = s;
      }
    }
  }

  if (clearR.length > 0) {
    return [
      toneMap(median(clearR)),
      toneMap(median(clearG)),
      toneMap(median(clearB)),
      255
    ];
  }

  if (bestFallback !== null) {
    return [
      toneMap(bestFallback.B04),
      toneMap(bestFallback.B03),
      toneMap(bestFallback.B02),
      255
    ];
  }

  return [0, 0, 0, 0];
}`;

const STATS_DAILY_CLEAR_EVALSCRIPT = `//VERSION=3
function setup() {
  return {
    input: [{ bands: ["SCL", "dataMask"] }],
    output: [
      { id: "clear", bands: 1 },
      { id: "dataMask", bands: 1 }
    ]
  };
}

function isClear(scl) {
  return scl !== 0 && scl !== 1 && scl !== 3 && scl !== 8 && scl !== 9 && scl !== 10 && scl !== 11;
}

function evaluatePixel(s) {
  var ok = s.dataMask === 1 && isClear(s.SCL);
  return {
    clear: [ok ? 1 : 0],
    dataMask: [s.dataMask]
  };
}`;

const STATS_COMPOSITE_CLEAR_EVALSCRIPT = `//VERSION=3
function setup() {
  return {
    input: [{ bands: ["SCL", "dataMask"] }],
    output: [
      { id: "clear", bands: 1 },
      { id: "dataMask", bands: 1 }
    ],
    mosaicking: "ORBIT"
  };
}

function isClear(scl) {
  return scl !== 0 && scl !== 1 && scl !== 3 && scl !== 8 && scl !== 9 && scl !== 10 && scl !== 11;
}

function evaluatePixel(samples) {
  var anyClear = 0;
  var hasMask = 0;
  for (var i = 0; i < samples.length; i++) {
    if (samples[i].dataMask === 1) {
      hasMask = 1;
      if (isClear(samples[i].SCL)) {
        anyClear = 1;
      }
    }
  }
  return {
    clear: [anyClear],
    dataMask: [hasMask]
  };
}`;

export function parseArgs(argv) {
    const args = {
        month: '',
        corridor: 'ppp1',
        dryRun: false,
        force: false,
        composite: false,
        minDay: DEFAULT_MIN_DAY
    };
    for (let i = 0; i < argv.length; i += 1) {
        const token = argv[i];
        if (token === '--month' && argv[i + 1]) {
            args.month = argv[i + 1];
            i += 1;
        } else if (token.startsWith('--month=')) {
            args.month = token.slice('--month='.length);
        } else if (token === '--corridor' && argv[i + 1]) {
            args.corridor = argv[i + 1];
            i += 1;
        } else if (token.startsWith('--corridor=')) {
            args.corridor = token.slice('--corridor='.length);
        } else if (token === '--min-day' && argv[i + 1]) {
            args.minDay = Number.parseInt(argv[i + 1], 10);
            i += 1;
        } else if (token.startsWith('--min-day=')) {
            args.minDay = Number.parseInt(token.slice('--min-day='.length), 10);
        } else if (token === '--dry-run') {
            args.dryRun = true;
        } else if (token === '--force') {
            args.force = true;
        } else if (token === '--composite') {
            args.composite = true;
        }
    }
    if (!Number.isInteger(args.minDay) || args.minDay < 1 || args.minDay > 28) {
        throw new Error(`Invalid --min-day "${args.minDay}". Expected integer 1..28.`);
    }
    return args;
}

function roundToOneDecimal(num) {
    return Math.round(num * 10) / 10;
}

function toWholeSecondIso(ms) {
    return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function selectBestOverpass(
    features,
    {
        maxSinglePassCloudPct = SINGLE_PASS_MAX_CLOUD_PCT,
        forceComposite = false,
        minDay = DEFAULT_MIN_DAY,
        dailyCorridorCloudMap = null
    } = {}
) {
    const items = Array.isArray(features) ? features : [];
    const groups = new Map();

    for (const feature of items) {
        const props = feature?.properties || {};
        const dt = props.datetime;
        const ts = typeof dt === 'string' ? Date.parse(dt) : NaN;
        if (!Number.isFinite(ts)) continue;
        if (new Date(ts).getUTCDate() < minDay) continue;

        const mgrsMatch =
            typeof feature?.id === 'string' ? feature.id.match(/_T(\d{2}[A-Z]{3})_/) : null;
        const tileId = props['s2:mgrs_tile'] || mgrsMatch?.[1] || 'unknown';

        const rawCloud = props['eo:cloud_cover'];
        const cloudCover =
            rawCloud !== null && rawCloud !== undefined && Number.isFinite(Number(rawCloud))
                ? Number(rawCloud)
                : 100;
        const platform = (props.platform || 'sentinel-2').toLowerCase();
        const hourBucket = new Date(ts).toISOString().slice(0, 13);
        const key = `${platform}|${hourBucket}`;

        let group = groups.get(key);
        if (!group) {
            group = {
                platform,
                tiles: new Set(),
                timestamps: [],
                cloudCovers: []
            };
            groups.set(key, group);
        }
        group.tiles.add(tileId);
        group.timestamps.push(ts);
        group.cloudCovers.push(cloudCover);
    }

    if (groups.size === 0) {
        return {
            acquisitionMode: 'monthly-composite',
            acquisitionAt: null,
            cloudCoverPct: null,
            platform: null,
            passCount: 0,
            fetchDateRange: null
        };
    }

    const overpasses = [...groups.values()].map((g) => {
        const sortedTs = [...g.timestamps].sort((a, b) => a - b);
        const minTs = sortedTs[0];
        const maxTs = sortedTs[sortedTs.length - 1];
        const sumCc = g.cloudCovers.reduce((acc, v) => acc + v, 0);
        const avgCloudCover = roundToOneDecimal(sumCc / g.cloudCovers.length);
        const maxCloudCover = roundToOneDecimal(Math.max(...g.cloudCovers));
        const dayKey = new Date(minTs).toISOString().slice(0, 10);
        const corridorCloud =
            dailyCorridorCloudMap instanceof Map && dailyCorridorCloudMap.has(dayKey)
                ? dailyCorridorCloudMap.get(dayKey)
                : null;
        const effectiveCloudCover = corridorCloud !== null ? corridorCloud : avgCloudCover;
        const effectiveMaxCloudCover = corridorCloud !== null ? corridorCloud : maxCloudCover;
        return {
            platform: g.platform,
            tiles: g.tiles,
            minTs,
            maxTs,
            acquisitionAt: toWholeSecondIso(minTs),
            avgCloudCover,
            maxCloudCover,
            effectiveCloudCover,
            effectiveMaxCloudCover
        };
    });

    const maxTilesInPass = Math.max(...overpasses.map((p) => p.tiles.size), 0);
    const fullPasses = overpasses.filter((p) => p.tiles.size >= maxTilesInPass);
    const candidates = fullPasses.length > 0 ? fullPasses : overpasses;

    const clearOverpasses = overpasses.filter((p) => p.effectiveCloudCover <= 85);
    const passCount = clearOverpasses.length > 0 ? clearOverpasses.length : overpasses.length;

    const goodVisibilityPasses = fullPasses.filter(
        (p) => p.effectiveMaxCloudCover <= maxSinglePassCloudPct
    );
    if (!forceComposite && goodVisibilityPasses.length > 0) {
        const latestGood = [...goodVisibilityPasses].sort((a, b) => {
            if (b.minTs !== a.minTs) return b.minTs - a.minTs;
            if (a.effectiveCloudCover !== b.effectiveCloudCover) {
                return a.effectiveCloudCover - b.effectiveCloudCover;
            }
            return a.avgCloudCover - b.avgCloudCover;
        });
        const best = latestGood[0];
        return {
            acquisitionMode: 'single-pass',
            acquisitionAt: best.acquisitionAt,
            cloudCoverPct: best.effectiveCloudCover,
            platform: best.platform,
            passCount,
            fetchDateRange: {
                from: toWholeSecondIso(best.minTs - 60_000),
                to: toWholeSecondIso(best.maxTs + 60_000)
            }
        };
    }

    const ranked = [...candidates].sort((a, b) => {
        const maxDiff = Math.round(a.effectiveMaxCloudCover) - Math.round(b.effectiveMaxCloudCover);
        if (maxDiff !== 0) return maxDiff;
        if (a.effectiveCloudCover !== b.effectiveCloudCover) {
            return a.effectiveCloudCover - b.effectiveCloudCover;
        }
        return b.minTs - a.minTs;
    });

    const best = ranked[0] || null;

    return {
        acquisitionMode: 'monthly-composite',
        acquisitionAt: best?.acquisitionAt ?? null,
        cloudCoverPct: best?.effectiveCloudCover ?? null,
        platform: best?.platform ?? null,
        passCount,
        fetchDateRange: null
    };
}

export function getMonthDateRange(month) {
    return getPreferredDateRange(month, 1);
}

export function getPreferredDateRange(month, minDay = DEFAULT_MIN_DAY) {
    if (!MONTH_REGEX.test(month)) {
        throw new Error(`Invalid --month "${month}". Expected YYYY-MM.`);
    }
    const [yearStr, monthStr] = month.split('-');
    const year = Number(yearStr);
    const monthNum = Number(monthStr);
    const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
    const clampedMinDay = Math.min(Math.max(1, minDay), lastDay);
    const fromDay = `${month}-${String(clampedMinDay).padStart(2, '0')}`;
    const toDay = `${month}-${String(lastDay).padStart(2, '0')}`;
    return {
        from: `${fromDay}T00:00:00Z`,
        to: `${toDay}T23:59:59Z`,
        fromDay,
        toDay,
        statsToExclusive: toWholeSecondIso(Date.UTC(year, monthNum, 1))
    };
}

export function groupTilesIntoBatches(z14Tiles, maxGridSpan = 8) {
    const buckets = new Map();
    for (const [x, y] of z14Tiles) {
        const bx = Math.floor(x / maxGridSpan);
        const by = Math.floor(y / maxGridSpan);
        const key = `${bx}:${by}`;
        let bucket = buckets.get(key);
        if (!bucket) {
            bucket = {
                minX: x,
                maxX: x,
                minY: y,
                maxY: y,
                tiles: []
            };
            buckets.set(key, bucket);
        }
        bucket.minX = Math.min(bucket.minX, x);
        bucket.maxX = Math.max(bucket.maxX, x);
        bucket.minY = Math.min(bucket.minY, y);
        bucket.maxY = Math.max(bucket.maxY, y);
        bucket.tiles.push([x, y]);
    }

    return [...buckets.values()].map((bucket) => {
        const cols = bucket.maxX - bucket.minX + 1;
        const rows = bucket.maxY - bucket.minY + 1;
        const [west, south] = tileToMercatorBounds(14, bucket.minX, bucket.maxY);
        const [, , east, north] = tileToMercatorBounds(14, bucket.maxX, bucket.minY);
        return {
            ...bucket,
            cols,
            rows,
            widthPx: cols * TILE_SIZE,
            heightPx: rows * TILE_SIZE,
            mercatorBbox: [west, south, east, north]
        };
    });
}

async function fetchWithRetry(url, options, maxAttempts = 4) {
    let lastError = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const res = await fetch(url, options);
        if (res.ok) return res;

        const body = await res.text().catch(() => '');
        if ((res.status === 429 || res.status >= 500) && attempt < maxAttempts) {
            const delayMs = 1000 * 2 ** (attempt - 1);
            await new Promise((resolve) => setTimeout(resolve, delayMs));
            continue;
        }
        lastError = new Error(`HTTP ${res.status} from ${url}: ${body.slice(0, 400)}`);
        break;
    }
    throw lastError;
}

async function getCdseAccessToken(clientId, clientSecret) {
    const body = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret
    });
    const res = await fetchWithRetry(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body
    });
    const json = await res.json();
    if (!json.access_token) {
        throw new Error('CDSE OAuth response did not include access_token');
    }
    return json.access_token;
}

async function searchCatalogOverpasses(token, bounds, dateRange) {
    const features = [];
    let nextToken = undefined;
    for (let page = 0; page < 5; page += 1) {
        const payload = {
            collections: ['sentinel-2-l2a'],
            bbox: bounds,
            datetime: `${dateRange.from}/${dateRange.to}`,
            limit: 100
        };
        if (nextToken !== undefined) {
            payload.next = nextToken;
        }
        const res = await fetchWithRetry(CATALOG_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });
        const json = await res.json();
        if (Array.isArray(json.features)) {
            features.push(...json.features);
        }
        if (json.context?.next !== undefined && json.context?.next !== null) {
            nextToken = json.context.next;
        } else {
            break;
        }
    }
    return features;
}

async function fetchDailyCorridorCloudMap(token, geometry, preferredRange) {
    const payload = {
        input: {
            bounds: { geometry },
            data: [{ type: 'sentinel-2-l2a', dataFilter: { maxCloudCoverage: 100 } }]
        },
        aggregation: {
            timeRange: {
                from: preferredRange.from,
                to: preferredRange.statsToExclusive
            },
            aggregationInterval: { of: 'P1D' },
            evalscript: STATS_DAILY_CLEAR_EVALSCRIPT,
            resx: 0.001,
            resy: 0.001
        }
    };

    const res = await fetchWithRetry(STATS_URL, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
    });
    const json = await res.json();
    const out = new Map();
    for (const bucket of json.data || []) {
        const stats = bucket?.outputs?.clear?.bands?.B0?.stats;
        const dayKey = bucket?.interval?.from?.slice(0, 10);
        if (!dayKey || !stats || stats.sampleCount === stats.noDataCount) continue;
        if (!Number.isFinite(stats.mean)) continue;
        out.set(dayKey, roundToOneDecimal((1 - stats.mean) * 100));
    }
    return out;
}

async function fetchCompositeCorridorCloudPct(token, geometry, range) {
    const spanDays = Math.max(
        1,
        Math.round((Date.parse(range.statsToExclusive) - Date.parse(range.from)) / 86_400_000)
    );
    const payload = {
        input: {
            bounds: { geometry },
            data: [{ type: 'sentinel-2-l2a', dataFilter: { maxCloudCoverage: 100 } }]
        },
        aggregation: {
            timeRange: {
                from: range.from,
                to: range.statsToExclusive
            },
            aggregationInterval: { of: `P${spanDays}D` },
            evalscript: STATS_COMPOSITE_CLEAR_EVALSCRIPT,
            resx: 0.001,
            resy: 0.001
        }
    };

    const res = await fetchWithRetry(STATS_URL, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
    });
    const json = await res.json();
    const stats = json.data?.[0]?.outputs?.clear?.bands?.B0?.stats;
    if (!stats || stats.sampleCount === stats.noDataCount || !Number.isFinite(stats.mean)) {
        return null;
    }
    return roundToOneDecimal((1 - stats.mean) * 100);
}

async function fetchBatchPng(token, batch, dateRange, maxCloudCoverage = 85) {
    const payload = {
        input: {
            bounds: {
                bbox: batch.mercatorBbox,
                properties: {
                    crs: 'http://www.opengis.net/def/crs/EPSG/0/3857'
                }
            },
            data: [
                {
                    type: 'sentinel-2-l2a',
                    dataFilter: {
                        timeRange: {
                            from: dateRange.from,
                            to: dateRange.to
                        },
                        maxCloudCoverage
                    }
                }
            ]
        },
        output: {
            width: batch.widthPx,
            height: batch.heightPx,
            responses: [
                {
                    identifier: 'default',
                    format: { type: 'image/png' }
                }
            ]
        },
        evalscript: EVALSCRIPT
    };

    const res = await fetchWithRetry(PROCESS_URL, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            Accept: 'image/png'
        },
        body: JSON.stringify(payload)
    });
    return Buffer.from(await res.arrayBuffer());
}

async function buildDownsampledParentRaw(z, x, y, childRawMap) {
    const canvas = Buffer.alloc(TILE_SIZE * 2 * TILE_SIZE * 2 * 4);
    let hasChild = false;

    for (let dx = 0; dx < 2; dx += 1) {
        for (let dy = 0; dy < 2; dy += 1) {
            const cx = x * 2 + dx;
            const cy = y * 2 + dy;
            const child = childRawMap.get(`${z + 1}/${cx}/${cy}`);
            if (!child) continue;
            hasChild = true;
            const offsetX = dx * TILE_SIZE;
            const offsetY = dy * TILE_SIZE;
            for (let row = 0; row < TILE_SIZE; row += 1) {
                const srcStart = row * TILE_SIZE * 4;
                const dstStart = ((offsetY + row) * (TILE_SIZE * 2) + offsetX) * 4;
                child.copy(canvas, dstStart, srcStart, srcStart + TILE_SIZE * 4);
            }
        }
    }

    if (!hasChild) return null;

    return sharp(canvas, { raw: { width: TILE_SIZE * 2, height: TILE_SIZE * 2, channels: 4 } })
        .resize(TILE_SIZE, TILE_SIZE, { kernel: sharp.kernel.lanczos3 })
        .raw()
        .toBuffer();
}

async function main() {
    dotenv.config({ path: path.resolve('.env') });
    dotenv.config({ path: path.resolve('.env.local'), override: false });

    const args = parseArgs(process.argv.slice(2));
    if (!args.month) {
        throw new Error('Missing required --month YYYY-MM argument.');
    }
    const fullRange = getMonthDateRange(args.month);
    const preferredRange = getPreferredDateRange(args.month, args.minDay);

    const dataDir = path.resolve('public/data/satellite');
    const corridorPath = path.join(dataDir, `corridor-${args.corridor}.json`);
    let corridor;
    try {
        corridor = JSON.parse(await fs.readFile(corridorPath, 'utf8'));
    } catch {
        throw new Error(
            `Missing corridor file ${corridorPath}. Run "npm run satellite:corridor" first.`
        );
    }

    const z14Tiles = corridor.coveringTiles?.['14'] || [];
    if (z14Tiles.length === 0) {
        throw new Error(`No z14 covering tiles found in ${corridorPath}`);
    }

    const batches = groupTilesIntoBatches(z14Tiles, 8);
    const totalPixels = batches.reduce((acc, b) => acc + b.widthPx * b.heightPx, 0);
    const clientId = process.env.SH_CLIENT_ID?.trim() || '';
    const clientSecret = process.env.SH_CLIENT_SECRET?.trim() || '';
    const hasCreds = Boolean(clientId && clientSecret);

    if (args.dryRun) {
        console.log(`Dry-run validation passed for ${args.corridor} (${args.month}):`);
        console.log(
            `  Preferred window (minDay=${args.minDay}): ${preferredRange.from} -> ${preferredRange.to}`
        );
        console.log(`  Fallback month window: ${fullRange.from} -> ${fullRange.to}`);
        console.log(
            `  Tile counts: z11=${corridor.tileCounts['11']}, z12=${corridor.tileCounts['12']}, z13=${corridor.tileCounts['13']}, z14=${corridor.tileCounts['14']}`
        );
        console.log(
            `  CDSE Process API plan: ${batches.length} batches (max 2048x2048 px), ${(totalPixels / 1e6).toFixed(2)} MP total`
        );
        console.log(
            `  Credentials (.env): ${hasCreds ? 'SH_CLIENT_ID & SH_CLIENT_SECRET present' : 'Not configured yet (add SH_CLIENT_ID & SH_CLIENT_SECRET to .env)'}`
        );
        return;
    }

    if (!hasCreds) {
        console.error(
            'Missing SH_CLIENT_ID or SH_CLIENT_SECRET. Copy .env.example to .env and add your Copernicus CDSE credentials.'
        );
        process.exitCode = 1;
        return;
    }

    const monthsDir = path.join(dataDir, 'months');
    await fs.mkdir(monthsDir, { recursive: true });
    const outPmtilesPath = path.join(monthsDir, `${args.month}.pmtiles`);
    if (!args.force) {
        try {
            await fs.access(outPmtilesPath);
            console.log(`${outPmtilesPath} already exists. Pass --force to overwrite.`);
            return;
        } catch {
            // proceed
        }
    }

    console.log(`Authenticating with Copernicus CDSE for ${args.month}...`);
    const token = await getCdseAccessToken(clientId, clientSecret);

    console.log(
        `Querying CDSE Catalog & corridor visibility for ${args.month} (day >= ${args.minDay})...`
    );
    const [catalogFeatures, dailyCorridorCloudMap] = await Promise.all([
        searchCatalogOverpasses(token, corridor.bounds, preferredRange),
        fetchDailyCorridorCloudMap(token, corridor.bufferPolygon.geometry, preferredRange)
    ]);
    const selected = selectBestOverpass(catalogFeatures, {
        forceComposite: args.composite,
        minDay: args.minDay,
        dailyCorridorCloudMap
    });

    let fetchDateRange;
    let acquisitionFrom = null;
    let acquisitionTo = null;
    let cloudCoverPct = selected.cloudCoverPct;
    let passCount = selected.passCount;
    const maxCloudCoverage = 100;

    if (selected.acquisitionMode === 'single-pass' && selected.fetchDateRange) {
        fetchDateRange = selected.fetchDateRange;
    } else {
        const lateCloudPct = await fetchCompositeCorridorCloudPct(
            token,
            corridor.bufferPolygon.geometry,
            preferredRange
        );
        if (lateCloudPct !== null && 100 - lateCloudPct >= MIN_COMPOSITE_CLEAR_PCT) {
            fetchDateRange = preferredRange;
            acquisitionFrom = preferredRange.fromDay;
            acquisitionTo = preferredRange.toDay;
            cloudCoverPct = lateCloudPct;
        } else {
            fetchDateRange = fullRange;
            acquisitionFrom = fullRange.fromDay;
            acquisitionTo = fullRange.toDay;
            const fullFeatures = await searchCatalogOverpasses(token, corridor.bounds, fullRange);
            passCount = Math.max(passCount, new Set(fullFeatures.map((f) => f?.properties?.datetime?.slice(0, 13)).filter(Boolean)).size);
            const fullCloudPct = await fetchCompositeCorridorCloudPct(
                token,
                corridor.bufferPolygon.geometry,
                fullRange
            );
            if (fullCloudPct !== null) {
                cloudCoverPct = fullCloudPct;
            }
        }
    }

    console.log(
        `  Selected mode: ${selected.acquisitionMode} | acquisitionAt=${selected.acquisitionAt || 'n/a'} | window=${acquisitionFrom && acquisitionTo ? `${acquisitionFrom}..${acquisitionTo}` : 'single-pass'} | platform=${selected.platform || 'n/a'} | corridorCloud=${cloudCoverPct ?? 'n/a'}% | passes=${passCount}`
    );

    const rawTilesByZoom = {
        14: new Map(),
        13: new Map(),
        12: new Map(),
        11: new Map()
    };

    for (let i = 0; i < batches.length; i += 1) {
        const batch = batches[i];
        console.log(
            `  Fetching batch ${i + 1}/${batches.length} (${batch.widthPx}x${batch.heightPx}, ${batch.tiles.length} z14 tiles)...`
        );
        const pngBuffer = await fetchBatchPng(token, batch, fetchDateRange, maxCloudCoverage);
        const { data: batchRaw } = await sharp(pngBuffer)
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });

        for (const [tx, ty] of batch.tiles) {
            const left = (tx - batch.minX) * TILE_SIZE;
            const top = (ty - batch.minY) * TILE_SIZE;
            const tileRaw = await sharp(batchRaw, {
                raw: { width: batch.widthPx, height: batch.heightPx, channels: 4 }
            })
                .extract({ left, top, width: TILE_SIZE, height: TILE_SIZE })
                .raw()
                .toBuffer();
            rawTilesByZoom[14].set(`14/${tx}/${ty}`, tileRaw);
        }
    }

    // Build z13 -> z12 -> z11 pyramid
    for (const z of [13, 12, 11]) {
        const coords = corridor.coveringTiles[String(z)] || [];
        for (const [tx, ty] of coords) {
            const raw = await buildDownsampledParentRaw(z, tx, ty, rawTilesByZoom[z + 1]);
            if (raw) {
                rawTilesByZoom[z].set(`${z}/${tx}/${ty}`, raw);
            }
        }
    }

    const fullCoords = corridor.fullCenterline?.geometry?.coordinates || corridor.centerline.geometry.coordinates;
    const connectionFeatures =
        corridor.fullConnections?.features || corridor.connections?.features || [];
    const mercatorSegments = [
        ...lineStringToMercatorSegments(fullCoords),
        ...connectionFeatures.flatMap((feat) =>
            feat?.geometry?.type === 'LineString'
                ? lineStringToMercatorSegments(feat.geometry.coordinates)
                : []
        )
    ];
    const innerMeters = corridor.innerSolidMeters ?? 550;
    const outerMeters = corridor.bufferMeters ?? 800;

    const encodedTiles = [];
    for (const z of [11, 12, 13, 14]) {
        const coords = corridor.coveringTiles[String(z)] || [];
        for (const [tx, ty] of coords) {
            const raw = rawTilesByZoom[z].get(`${z}/${tx}/${ty}`);
            if (!raw) continue;
            const webp = await encodeDitheredTileWebP(
                raw,
                TILE_SIZE,
                TILE_SIZE,
                z,
                tx,
                ty,
                mercatorSegments,
                { innerMeters, outerMeters }
            );
            if (webp) {
                encodedTiles.push({ z, x: tx, y: ty, data: webp });
            }
        }
    }

    if (encodedTiles.length === 0) {
        throw new Error(`No non-empty tiles produced for ${args.month}. Check Sentinel-2 coverage/cloud mask.`);
    }

    const [minLon, minLat, maxLon, maxLat] = corridor.bounds;
    const center = [(minLon + maxLon) / 2, (minLat + maxLat) / 2, 12];
    const pmtilesMetadata = {
        name: `LAV ${corridor.id.toUpperCase()} ${args.month}`,
        format: 'webp',
        attribution: 'Copernicus Sentinel-2 L2A',
        acquisitionMode: selected.acquisitionMode
    };
    if (selected.acquisitionAt) {
        pmtilesMetadata.acquisitionAt = selected.acquisitionAt;
    }
    const pmtilesBuf = await packTilesToPMTiles(encodedTiles, {
        bounds: corridor.bounds,
        center,
        metadata: pmtilesMetadata
    });

    const sampleTile = encodedTiles[0];
    await verifyPMTilesBuffer(pmtilesBuf, [[sampleTile.z, sampleTile.x, sampleTile.y]]);
    await fs.writeFile(outPmtilesPath, pmtilesBuf);

    // Update manifest.json
    const manifestPath = path.join(dataDir, 'manifest.json');
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    const nextEntry = {
        month: args.month,
        url: `months/${args.month}.pmtiles`,
        sizeBytes: pmtilesBuf.byteLength,
        tileCount: encodedTiles.length,
        generatedAt: new Date().toISOString(),
        acquisitionMode: selected.acquisitionMode
    };
    if (selected.acquisitionAt) {
        nextEntry.acquisitionAt = selected.acquisitionAt;
    }
    if (acquisitionFrom && acquisitionTo) {
        nextEntry.acquisitionFrom = acquisitionFrom;
        nextEntry.acquisitionTo = acquisitionTo;
    }
    if (cloudCoverPct !== null && cloudCoverPct !== undefined) {
        nextEntry.cloudCoverPct = cloudCoverPct;
    }
    if (selected.platform) {
        nextEntry.platform = selected.platform;
    }
    if (passCount > 0) {
        nextEntry.passCount = passCount;
    }
    const filteredMonths = (manifest.months || []).filter((m) => m.month !== args.month);
    filteredMonths.push(nextEntry);
    filteredMonths.sort((a, b) => a.month.localeCompare(b.month));
    manifest.months = filteredMonths;
    manifest.updatedAt = new Date().toISOString();
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));

    console.log(
        `Packed ${encodedTiles.length} dithered WebP tiles into ${outPmtilesPath} (${(pmtilesBuf.byteLength / 1024).toFixed(1)} KiB)`
    );
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
    await main();
}
