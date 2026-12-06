import sharp from 'sharp';
import { encodePMTiles } from '@loaders.gl/tiles/pmtiles/api';
import { PMTiles, TileType } from 'pmtiles';

export const EARTH_RADIUS_M = 6378137;
export const MERCATOR_MAX = Math.PI * EARTH_RADIUS_M;
const MAX_LAT = 85.05112877980659;

/**
 * Normalized 4x4 Bayer ordered-dither threshold matrix in [0, 1).
 */
const BAYER_RAW = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5]
];

export const BAYER_4X4 = BAYER_RAW.map((row) => row.map((v) => (v + 0.5) / 16));

export function lonLatToMercator(lon, lat) {
    const clampedLat = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
    const x = (lon * Math.PI * EARTH_RADIUS_M) / 180;
    const sin = Math.sin((clampedLat * Math.PI) / 180);
    const y = (EARTH_RADIUS_M / 2) * Math.log((1 + sin) / (1 - sin));
    return [x, y];
}

export function mercatorToLonLat(mx, my) {
    const lon = (mx * 180) / (Math.PI * EARTH_RADIUS_M);
    const lat = ((2 * Math.atan(Math.exp(my / EARTH_RADIUS_M)) - Math.PI / 2) * 180) / Math.PI;
    return [lon, lat];
}

export function tileToMercatorBounds(z, x, y) {
    const worldSize = 2 * MERCATOR_MAX;
    const tileSpan = worldSize / 2 ** z;
    const minX = -MERCATOR_MAX + x * tileSpan;
    const maxX = minX + tileSpan;
    const maxY = MERCATOR_MAX - y * tileSpan;
    const minY = maxY - tileSpan;
    return [minX, minY, maxX, maxY];
}

export function lonLatToTileXY(lon, lat, z) {
    const n = 2 ** z;
    const clampedLat = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
    const x = Math.max(0, Math.min(n - 1, Math.floor(((lon + 180) / 360) * n)));
    const latRad = (clampedLat * Math.PI) / 180;
    const yNorm = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2;
    const y = Math.max(0, Math.min(n - 1, Math.floor(yNorm * n)));
    return [x, y];
}

export function lineStringToMercatorSegments(coords) {
    const segments = [];
    for (let i = 1; i < coords.length; i += 1) {
        const [x1, y1] = lonLatToMercator(coords[i - 1][0], coords[i - 1][1]);
        const [x2, y2] = lonLatToMercator(coords[i][0], coords[i][1]);
        if (x1 === x2 && y1 === y2) continue;
        segments.push({
            x1,
            y1,
            x2,
            y2,
            minX: Math.min(x1, x2),
            minY: Math.min(y1, y2),
            maxX: Math.max(x1, x2),
            maxY: Math.max(y1, y2)
        });
    }
    return segments;
}

export function pointToSegmentDistanceSq(px, py, seg) {
    const dx = seg.x2 - seg.x1;
    const dy = seg.y2 - seg.y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) {
        const vx = px - seg.x1;
        const vy = py - seg.y1;
        return vx * vx + vy * vy;
    }
    let t = ((px - seg.x1) * dx + (py - seg.y1) * dy) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const projX = seg.x1 + t * dx;
    const projY = seg.y1 + t * dy;
    const vx = px - projX;
    const vy = py - projY;
    return vx * vx + vy * vy;
}

function pointToRectDistanceSq(px, py, minX, minY, maxX, maxY) {
    const dx = px < minX ? minX - px : px > maxX ? px - maxX : 0;
    const dy = py < minY ? minY - py : py > maxY ? py - maxY : 0;
    return dx * dx + dy * dy;
}

function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
    const cross = (ux, uy, vx, vy) => ux * vy - uy * vx;
    const d1 = cross(dx - cx, dy - cy, ax - cx, ay - cy);
    const d2 = cross(dx - cx, dy - cy, bx - cx, by - cy);
    const d3 = cross(bx - ax, by - ay, cx - ax, cy - ay);
    const d4 = cross(bx - ax, by - ay, dx - ax, dy - ay);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
        return true;
    }
    const onSeg = (px, py, qx, qy, rx, ry) =>
        qx <= Math.max(px, rx) && qx >= Math.min(px, rx) && qy <= Math.max(py, ry) && qy >= Math.min(py, ry);
    if (d1 === 0 && onSeg(cx, cy, ax, ay, dx, dy)) return true;
    if (d2 === 0 && onSeg(cx, cy, bx, by, dx, dy)) return true;
    if (d3 === 0 && onSeg(ax, ay, cx, cy, bx, by)) return true;
    if (d4 === 0 && onSeg(ax, ay, dx, dy, bx, by)) return true;
    return false;
}

export function rectToSegmentMinDistanceSq(minX, minY, maxX, maxY, seg) {
    const p1Inside = seg.x1 >= minX && seg.x1 <= maxX && seg.y1 >= minY && seg.y1 <= maxY;
    const p2Inside = seg.x2 >= minX && seg.x2 <= maxX && seg.y2 >= minY && seg.y2 <= maxY;
    if (p1Inside || p2Inside) return 0;

    // Segment intersecting any of the 4 edges of the rectangle
    if (
        segmentsIntersect(seg.x1, seg.y1, seg.x2, seg.y2, minX, minY, maxX, minY) ||
        segmentsIntersect(seg.x1, seg.y1, seg.x2, seg.y2, maxX, minY, maxX, maxY) ||
        segmentsIntersect(seg.x1, seg.y1, seg.x2, seg.y2, maxX, maxY, minX, maxY) ||
        segmentsIntersect(seg.x1, seg.y1, seg.x2, seg.y2, minX, maxY, minX, minY)
    ) {
        return 0;
    }

    let best = Math.min(
        pointToRectDistanceSq(seg.x1, seg.y1, minX, minY, maxX, maxY),
        pointToRectDistanceSq(seg.x2, seg.y2, minX, minY, maxX, maxY),
        pointToSegmentDistanceSq(minX, minY, seg),
        pointToSegmentDistanceSq(maxX, minY, seg),
        pointToSegmentDistanceSq(maxX, maxY, seg),
        pointToSegmentDistanceSq(minX, maxY, seg)
    );
    return best;
}

export function tileIntersectsCorridor(z, x, y, mercatorSegments, bufferMeters = 800) {
    const [minX, minY, maxX, maxY] = tileToMercatorBounds(z, x, y);
    const centerLatDeg = mercatorToLonLat((minX + maxX) / 2, (minY + maxY) / 2)[1];
    const cosLat = Math.cos((centerLatDeg * Math.PI) / 180);
    const maxMercatorDist = bufferMeters / cosLat;
    const maxMercatorDistSq = maxMercatorDist * maxMercatorDist;

    for (let i = 0; i < mercatorSegments.length; i += 1) {
        const seg = mercatorSegments[i];
        if (
            seg.maxX < minX - maxMercatorDist ||
            seg.minX > maxX + maxMercatorDist ||
            seg.maxY < minY - maxMercatorDist ||
            seg.minY > maxY + maxMercatorDist
        ) {
            continue;
        }
        if (rectToSegmentMinDistanceSq(minX, minY, maxX, maxY, seg) <= maxMercatorDistSq) {
            return true;
        }
    }
    return false;
}

export function smoothstep(edge0, edge1, x) {
    if (edge0 === edge1) return x < edge0 ? 0 : 1;
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

export function computeCorridorAlpha(distanceMeters, px, py, innerMeters = 550, outerMeters = 800) {
    if (distanceMeters <= innerMeters) return 255;
    if (distanceMeters >= outerMeters) return 0;
    const t = 1 - smoothstep(innerMeters, outerMeters, distanceMeters);
    const threshold = BAYER_4X4[py & 3][px & 3];
    return t > threshold ? 255 : 0;
}

export function applyCorridorDitherMask(
    rgba,
    width,
    height,
    z,
    x,
    y,
    mercatorSegments,
    { innerMeters = 550, outerMeters = 800 } = {}
) {
    const out = new Uint8Array(rgba.length);
    const [minX, minY, maxX, maxY] = tileToMercatorBounds(z, x, y);
    const centerLatDeg = mercatorToLonLat((minX + maxX) / 2, (minY + maxY) / 2)[1];
    const cosLat = Math.cos((centerLatDeg * Math.PI) / 180);
    const padMercator = outerMeters / cosLat;
    const padMercatorSq = padMercator * padMercator;

    const localSegs = [];
    for (let i = 0; i < mercatorSegments.length; i += 1) {
        const seg = mercatorSegments[i];
        if (
            seg.maxX < minX - padMercator ||
            seg.minX > maxX + padMercator ||
            seg.maxY < minY - padMercator ||
            seg.minY > maxY + padMercator
        ) {
            continue;
        }
        localSegs.push(seg);
    }

    if (localSegs.length === 0) {
        return { buffer: out, opaquePixels: 0 };
    }

    const pixelSpanX = (maxX - minX) / width;
    const pixelSpanY = (maxY - minY) / height;
    let opaquePixels = 0;

    for (let py = 0; py < height; py += 1) {
        const my = maxY - (py + 0.5) * pixelSpanY;
        const rowOffset = py * width * 4;
        for (let px = 0; px < width; px += 1) {
            const idx = rowOffset + px * 4;
            if (rgba[idx + 3] === 0) {
                continue;
            }
            const mx = minX + (px + 0.5) * pixelSpanX;

            let minDistSq = Infinity;
            for (let i = 0; i < localSegs.length; i += 1) {
                const seg = localSegs[i];
                if (
                    mx < seg.minX - padMercator ||
                    mx > seg.maxX + padMercator ||
                    my < seg.minY - padMercator ||
                    my > seg.maxY + padMercator
                ) {
                    continue;
                }
                const dSq = pointToSegmentDistanceSq(mx, my, seg);
                if (dSq < minDistSq) {
                    minDistSq = dSq;
                }
            }

            if (minDistSq > padMercatorSq) {
                continue;
            }

            const distMeters = Math.sqrt(minDistSq) * cosLat;
            const alpha = computeCorridorAlpha(distMeters, px, py, innerMeters, outerMeters);
            if (alpha === 0) {
                continue;
            }

            out[idx] = rgba[idx];
            out[idx + 1] = rgba[idx + 1];
            out[idx + 2] = rgba[idx + 2];
            out[idx + 3] = Math.round((rgba[idx + 3] * alpha) / 255);
            if (out[idx + 3] > 0) {
                opaquePixels += 1;
            }
        }
    }

    return { buffer: out, opaquePixels };
}

export async function encodeDitheredTileWebP(
    rgba,
    width,
    height,
    z,
    x,
    y,
    mercatorSegments,
    options = {}
) {
    const { buffer, opaquePixels } = applyCorridorDitherMask(
        rgba,
        width,
        height,
        z,
        x,
        y,
        mercatorSegments,
        options
    );
    if (opaquePixels === 0) {
        return null;
    }

    return sharp(buffer, { raw: { width, height, channels: 4 } })
        .webp({ quality: 80, alphaQuality: 85 })
        .toBuffer();
}

export async function packTilesToPMTiles(tiles, { bounds, center, metadata = {} } = {}) {
    const arrayBuffer = await encodePMTiles(tiles, {
        tileType: 'webp',
        tileCompression: 'none',
        internalCompression: 'none',
        bounds,
        center,
        metadata
    });
    return Buffer.from(arrayBuffer);
}

export async function verifyPMTilesBuffer(buffer, sampleTiles = []) {
    const uint8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const arrayBuffer = uint8.buffer.slice(uint8.byteOffset, uint8.byteOffset + uint8.byteLength);

    const source = {
        getKey: () => 'memory://pmtiles-verify',
        getBytes: async (offset, length) => ({
            data: arrayBuffer.slice(offset, offset + length)
        })
    };

    const reader = new PMTiles(source);
    const header = await reader.getHeader();

    if (header.tileType !== TileType.Webp) {
        throw new Error(`Expected PMTiles TileType.Webp (${TileType.Webp}), got ${header.tileType}`);
    }
    if (header.minZoom > header.maxZoom) {
        throw new Error(`Invalid zoom range ${header.minZoom}..${header.maxZoom}`);
    }

    for (const [z, x, y] of sampleTiles) {
        const res = await reader.getZxy(z, x, y);
        if (!res || !res.data || res.data.byteLength < 12) {
            throw new Error(`Missing or empty sample tile ${z}/${x}/${y} in PMTiles archive`);
        }
        const bytes = new Uint8Array(res.data);
        const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
        const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
        if (riff !== 'RIFF' || webp !== 'WEBP') {
            throw new Error(`Sample tile ${z}/${x}/${y} is not a valid WebP payload`);
        }
    }

    return header;
}
