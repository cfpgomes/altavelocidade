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

export function parseArgs(argv) {
    const args = {
        month: '',
        corridor: 'ppp1',
        dryRun: false,
        force: false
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
        } else if (token === '--dry-run') {
            args.dryRun = true;
        } else if (token === '--force') {
            args.force = true;
        }
    }
    return args;
}

export function getMonthDateRange(month) {
    if (!MONTH_REGEX.test(month)) {
        throw new Error(`Invalid --month "${month}". Expected YYYY-MM.`);
    }
    const [yearStr, monthStr] = month.split('-');
    const year = Number(yearStr);
    const monthNum = Number(monthStr);
    const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
    return {
        from: `${month}-01T00:00:00Z`,
        to: `${month}-${String(lastDay).padStart(2, '0')}T23:59:59Z`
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

async function fetchBatchPng(token, batch, dateRange) {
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
                        maxCloudCoverage: 85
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
    const dateRange = getMonthDateRange(args.month);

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
        console.log(`  Date window: ${dateRange.from} -> ${dateRange.to}`);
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
        const pngBuffer = await fetchBatchPng(token, batch, dateRange);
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
    const mercatorSegments = lineStringToMercatorSegments(fullCoords);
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
    const pmtilesBuf = await packTilesToPMTiles(encodedTiles, {
        bounds: corridor.bounds,
        center,
        metadata: {
            name: `LAV ${corridor.id.toUpperCase()} ${args.month}`,
            format: 'webp',
            attribution: 'Copernicus Sentinel-2 L2A'
        }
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
        generatedAt: new Date().toISOString()
    };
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
