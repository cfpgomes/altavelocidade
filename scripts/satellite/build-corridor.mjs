import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import * as shapefile from 'shapefile';
import proj4 from 'proj4';
import * as turf from '@turf/turf';
import {
    lineStringToMercatorSegments,
    lonLatToTileXY,
    tileIntersectsCorridor
} from './dither-and-pack.mjs';

const EPSG3763 =
    '+proj=tmerc +lat_0=39.66825833333333 +lon_0=-8.133108333333334 +k=1 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';

const CACHE_DIR = path.resolve('scripts/satellite/.cache');
const OUT_DIR = path.resolve('public/data/satellite');
const BUFFER_METERS = 800;
const INNER_SOLID_METERS = 550;
const ZOOMS = [11, 12, 13, 14];

const toWgs84 = ([x, y]) => {
    const [lon, lat] = proj4(EPSG3763, 'EPSG:4326', [x, y]);
    return [Number(lon.toFixed(6)), Number(lat.toFixed(6))];
};

async function readShapefileFromZip(zip, basePath) {
    const shpFile = zip.file(`${basePath}.shp`);
    const dbfFile = zip.file(`${basePath}.dbf`);
    if (!shpFile) {
        throw new Error(`Missing shapefile inside archive: ${basePath}.shp`);
    }
    const shpBuf = await shpFile.async('nodebuffer');
    const dbfBuf = dbfFile ? await dbfFile.async('nodebuffer') : undefined;
    const source = await shapefile.open(shpBuf, dbfBuf, { encoding: 'utf-8' });
    const features = [];
    while (true) {
        const record = await source.read();
        if (record.done) break;
        if (record.value?.geometry) {
            features.push(record.value);
        }
    }
    return features;
}

function parsePkMeters(text) {
    const match = String(text || '').trim().match(/^(\d+)\+(\d+)$/);
    if (!match) return null;
    return Number(match[1]) * 1000 + Number(match[2]);
}

function tickMidpoint3763(coords) {
    const first = coords[0];
    const last = coords[coords.length - 1];
    return [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2];
}

function extractMainlineTickPoints(tikFeatures, textFeatures, minPk, maxPk) {
    const midpoints = tikFeatures
        .filter((f) => f.geometry?.type === 'LineString' && f.geometry.coordinates.length >= 2)
        .map((f) => tickMidpoint3763(f.geometry.coordinates));

    const byPk = new Map();
    for (const feature of textFeatures) {
        if (feature.geometry?.type !== 'Point') continue;
        const pk = parsePkMeters(feature.properties?.TEXTSTRING);
        if (pk === null || pk < minPk || pk > maxPk) continue;

        const [tx, ty] = feature.geometry.coordinates;
        let bestDist = Infinity;
        let bestMid = null;
        for (const mid of midpoints) {
            const dist = Math.hypot(mid[0] - tx, mid[1] - ty);
            if (dist < bestDist) {
                bestDist = dist;
                bestMid = mid;
            }
        }
        if (bestMid && bestDist <= 25 && !byPk.has(pk)) {
            byPk.set(pk, bestMid);
        }
    }

    return [...byPk.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([pk, coord]) => ({ pk, coord }));
}

function deduplicateMeters(coords3763, minSpacingMeters = 0.5) {
    const out = [];
    for (const pt of coords3763) {
        if (out.length === 0) {
            out.push(pt);
            continue;
        }
        const prev = out[out.length - 1];
        if (Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) >= minSpacingMeters) {
            out.push(pt);
        }
    }
    return out;
}

function centroidWgs84(features) {
    const wgsFeatures = features.map((f) => {
        const geom = f.geometry;
        if (geom.type === 'Point') {
            return turf.point(toWgs84(geom.coordinates));
        }
        if (geom.type === 'LineString') {
            return turf.lineString(geom.coordinates.map(toWgs84));
        }
        if (geom.type === 'Polygon') {
            return turf.polygon(geom.coordinates.map((ring) => ring.map(toWgs84)));
        }
        if (geom.type === 'MultiPolygon') {
            return turf.multiPolygon(
                geom.coordinates.map((poly) => poly.map((ring) => ring.map(toWgs84)))
            );
        }
        throw new Error(`Unsupported geometry type for centroid: ${geom.type}`);
    });
    const center = turf.centroid(turf.featureCollection(wgsFeatures));
    return center.geometry.coordinates.map((n) => Number(n.toFixed(6)));
}

function geometryToWgs84Feature(geom) {
    if (geom.type === 'Polygon') {
        return turf.polygon(geom.coordinates.map((ring) => ring.map(toWgs84)));
    }
    if (geom.type === 'MultiPolygon') {
        return turf.multiPolygon(
            geom.coordinates.map((poly) => poly.map((ring) => ring.map(toWgs84)))
        );
    }
    if (geom.type === 'LineString') {
        return turf.lineString(geom.coordinates.map(toWgs84));
    }
    if (geom.type === 'Point') {
        return turf.point(toWgs84(geom.coordinates));
    }
    return null;
}

const LOCALITY_OVERRIDES = {
    'União das freguesias de Anta e Guetim': 'Anta / Guetim',
    'União das freguesias de Santa Maria da Feira, Travanca, Sanfins e Espargo': 'Santa Maria da Feira',
    'União de freguesias de São Miguel de Souto e Mosteirô': 'Souto / Mosteirô',
    'União das freguesias de Ovar, São João, Arada e São Vicente de Pereira Jusã': 'Ovar',
    'União das freguesias de Beduído e Veiros': 'Estarreja (Beduído)',
    'União das freguesias de Canelas e Fermelã': 'Canelas / Fermelã',
    'Albergaria-a-Velha e Valmaior': 'Albergaria-a-Velha',
    'São João de Loure e Frossos': 'São João de Loure',
    'Eixo e Eirol': 'Eixo / Eirol',
    'Requeixo, Nossa Senhora de Fátima e Nariz': 'Oiã / Requeixo'
};

function normalizeLocality(freguesia, municipio) {
    if (!freguesia) return municipio || 'LAV';
    if (LOCALITY_OVERRIDES[freguesia]) return LOCALITY_OVERRIDES[freguesia];
    return freguesia
        .replace(/^Uni[aã]o d(?:as|e) freguesias d[aeo]s?\s+/i, '')
        .trim();
}

function slugifyAscii(text) {
    return String(text)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function formatStructureLength(meters, lang) {
    if (meters >= 1000) {
        const km = (meters / 1000).toFixed(1);
        return lang === 'pt' ? `${km.replace('.', ',')} km` : `${km} km`;
    }
    return `${meters} m`;
}

function extractSt6AveiroConnection(tikFeatures, textFeatures) {
    const midpoints = tikFeatures
        .filter((f) => f.geometry?.type === 'LineString' && f.geometry.coordinates.length >= 2)
        .map((f) => tickMidpoint3763(f.geometry.coordinates));

    const byPk = new Map();
    for (const feature of textFeatures) {
        if (feature.geometry?.type !== 'Point') continue;
        const pk = parsePkMeters(feature.properties?.TEXTSTRING);
        if (pk === null || pk >= 15500) continue;

        const [tx, ty] = feature.geometry.coordinates;
        let bestDist = Infinity;
        let bestMid = null;
        for (const mid of midpoints) {
            const dist = Math.hypot(mid[0] - tx, mid[1] - ty);
            if (dist < bestDist) {
                bestDist = dist;
                bestMid = mid;
            }
        }
        if (bestMid && bestDist <= 25) {
            if (!byPk.has(pk)) byPk.set(pk, []);
            byPk.get(pk).push(bestMid);
        }
    }

    const avgPts = (pts) => [
        pts.reduce((s, p) => s + p[0], 0) / pts.length,
        pts.reduce((s, p) => s + p[1], 0) / pts.length
    ];

    const pk200 = byPk.get(200);
    if (!pk200?.length) {
        throw new Error('Missing ST6 0+200 reference ticks in ST2/Km_tiks');
    }
    const mid200 = avgPts(pk200);

    const pk0Near = (byPk.get(0) || []).filter((p) => Math.hypot(p[0] - mid200[0], p[1] - mid200[1]) < 400);
    const pk100Near = (byPk.get(100) || []).filter((p) => Math.hypot(p[0] - mid200[0], p[1] - mid200[1]) < 250);

    const coords3763 = [];
    if (pk0Near.length > 0) coords3763.push(avgPts(pk0Near));
    if (pk100Near.length > 0) coords3763.push(avgPts(pk100Near));

    for (let pk = 200; pk <= 8300; pk += 100) {
        const pts = byPk.get(pk);
        if (pts?.length) coords3763.push(avgPts(pts));
    }
    const pk8325 = byPk.get(8325);
    if (pk8325?.length) coords3763.push(pk8325[0]);

    // Reverse to run from mainline bifurcation (PK 47.09) -> Linha do Norte (Cacia/Aveiro)
    return coords3763.reverse().map(toWgs84);
}

function extractSt5NorthTieIn(st5All, northEndpointWgs) {
    const northTicks = st5All
        .filter(
            (f) =>
                f.properties?.LAYER === 'TRA_PLA_EIXO_VDL_PK_Tick_LXI_VD' &&
                f.geometry?.type === 'LineString' &&
                f.geometry.coordinates.length >= 2
        )
        .map((f) => tickMidpoint3763(f.geometry.coordinates))
        .map(toWgs84)
        .filter(([, lat]) => lat > northEndpointWgs[1])
        .sort((a, b) => a[1] - b[1]);

    const deduped = [northEndpointWgs];
    for (const pt of northTicks) {
        const prev = deduped[deduped.length - 1];
        if (turf.distance(turf.point(prev), turf.point(pt), { units: 'meters' }) >= 15) {
            deduped.push(pt);
        }
    }
    return deduped;
}

function computeCoveringTiles(bounds, mercatorSegments, bufferMeters) {
    const [minLon, minLat, maxLon, maxLat] = bounds;
    const byZoom = {};
    for (const z of ZOOMS) {
        const [x0, y1] = lonLatToTileXY(minLon, minLat, z);
        const [x1, y0] = lonLatToTileXY(maxLon, maxLat, z);
        const tiles = [];
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x += 1) {
            for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y += 1) {
                if (tileIntersectsCorridor(z, x, y, mercatorSegments, bufferMeters)) {
                    tiles.push([x, y]);
                }
            }
        }
        byZoom[String(z)] = tiles;
    }
    return byZoom;
}

async function main() {
    const [axBuf, aneBuf] = await Promise.all([
        fs.readFile(path.join(CACHE_DIR, 'AX15_Vectores_Shapes.zip')),
        fs.readFile(path.join(CACHE_DIR, 'ANE20_SHP.zip'))
    ]);

    const axOuter = await JSZip.loadAsync(axBuf);
    const axInnerFile = axOuter.file('A15_Vectores_Shapes/shapefiles.zip');
    if (!axInnerFile) throw new Error('Missing A15_Vectores_Shapes/shapefiles.zip');
    const axInner = await JSZip.loadAsync(await axInnerFile.async('nodebuffer'));

    const aneOuter = await JSZip.loadAsync(aneBuf);
    const aneInnerFile = aneOuter.file('ANE20_00 - SHP/PF10200.PR.10.02.03.AMB.01_02_04a07_09a13.zip');
    if (!aneInnerFile) throw new Error('Missing inner ANE20 shapefile zip');
    const aneInner = await JSZip.loadAsync(await aneInnerFile.async('nodebuffer'));

    // 1. Read ST4 and ST5 approved May/June 2026 centerlines & POI layers from AX15
    const [st5All, st4All, santoOvidioFeats, st4EmergFeats] = await Promise.all([
        readShapefileFromZip(axInner, 'projeto/ST5_via'),
        readShapefileFromZip(axInner, 'projeto/ST4_VIA_linhas'),
        readShapefileFromZip(axInner, 'projeto/StOvidioFinalSuperficies_poli'),
        readShapefileFromZip(axInner, 'projeto/ST4_aemergenciaPoligonos')
    ]);
    const st5Raw = st5All.filter(
        (f) => f.properties?.LAYER === 'VIA-H-GTR_Eixo-Fill-LIX_VA' && f.geometry?.type === 'LineString'
    );
    const st4Raw = st4All.filter(
        (f) => f.properties?.LAYER === 'VIA-H-GTR_Eixo-Fill-VA' && f.geometry?.type === 'LineString'
    );
    if (st5Raw.length !== 1 || st4Raw.length !== 1) {
        throw new Error(`Expected 1 centerline each for ST5 and ST4, got ${st5Raw.length} and ${st4Raw.length}`);
    }
    const st5Coords = st5Raw[0].geometry.coordinates;
    const st4Coords = st4Raw[0].geometry.coordinates;

    // 2. Read ST1-ST3 Km_tiks + Km_texto
    const [st1Tiks, st1Text, st2Tiks, st2Text, st3Tiks, kmStFeatures] = await Promise.all([
        readShapefileFromZip(aneInner, 'BASES/1_SHP_Tracado/ST1/Km_tiks'),
        readShapefileFromZip(aneInner, 'BASES/1_SHP_Tracado/ST1/Km_texto'),
        readShapefileFromZip(aneInner, 'BASES/1_SHP_Tracado/ST2/Km_tiks'),
        readShapefileFromZip(aneInner, 'BASES/1_SHP_Tracado/ST2/Km_texto'),
        readShapefileFromZip(aneInner, 'BASES/1_SHP_Tracado/ST3/Km_tiks'),
        readShapefileFromZip(aneInner, 'BASES/01_Enquadramento/Km_ST')
    ]);

    const st1Pts = extractMainlineTickPoints(st1Tiks, st1Text, 0, 15500);
    const st2Pts = extractMainlineTickPoints(st2Tiks, st2Text, 15500, 33200);
    // ST3 Km_texto labels sit ~22-107 m off the centerline, while ST3/Km_tiks has no spur and runs N->S (49+900..33+300).
    const st3Coords = [...st3Tiks]
        .filter((f) => f.geometry?.type === 'LineString' && f.geometry.coordinates.length >= 2)
        .reverse()
        .map((f) => tickMidpoint3763(f.geometry.coordinates));

    // 3. Stitch South -> North in EPSG:3763
    const st1Coords = st1Pts.map((p) => p.coord);
    const st2Coords = st2Pts.filter((p) => p.pk > 15500).map((p) => p.coord);
    const st3MainCoords = st3Coords.slice(0, -1); // exclude 49+900 which matches st4Coords[0] within 2 m

    const junctionGaps = [
        Math.hypot(st2Coords[0][0] - st1Coords.at(-1)[0], st2Coords[0][1] - st1Coords.at(-1)[1]),
        Math.hypot(st3MainCoords[0][0] - st2Coords.at(-1)[0], st3MainCoords[0][1] - st2Coords.at(-1)[1]),
        Math.hypot(st4Coords[0][0] - st3MainCoords.at(-1)[0], st4Coords[0][1] - st3MainCoords.at(-1)[1]),
        Math.hypot(st5Coords[1][0] - st4Coords.at(-1)[0], st5Coords[1][1] - st4Coords.at(-1)[1])
    ];
    const maxJunctionGap = Math.max(...junctionGaps);
    if (maxJunctionGap > 250) {
        throw new Error(`Unexpected subtroço junction gap: ${maxJunctionGap.toFixed(1)} m`);
    }

    const stitchedSouthToNorth = deduplicateMeters([
        ...st1Coords,
        ...st2Coords,
        ...st3MainCoords,
        ...st4Coords,
        ...st5Coords.slice(2)
    ]);

    // Sanity check segment lengths (ST4 has straight CAD tangents up to ~1.55 km)
    let maxSegmentMeters = 0;
    for (let i = 1; i < stitchedSouthToNorth.length; i += 1) {
        const d = Math.hypot(
            stitchedSouthToNorth[i][0] - stitchedSouthToNorth[i - 1][0],
            stitchedSouthToNorth[i][1] - stitchedSouthToNorth[i - 1][1]
        );
        if (d > maxSegmentMeters) maxSegmentMeters = d;
    }
    if (maxSegmentMeters > 2000) {
        throw new Error(`Unexpected segment length along stitched centerline: ${maxSegmentMeters.toFixed(1)} m`);
    }

    // 4. Project to WGS84 and reverse to North -> South (PK 0.0 Porto-Campanha -> ~PK 71.1 Oia)
    const wgsCoordsNorthToSouth = [...stitchedSouthToNorth].reverse().map(toWgs84);
    const fullLine = turf.lineString(wgsCoordsNorthToSouth);
    const totalLengthKm = Number(turf.length(fullLine, { units: 'kilometers' }).toFixed(3));
    if (totalLengthKm < 68 || totalLengthKm > 75) {
        throw new Error(`Unexpected corridor length: ${totalLengthKm} km`);
    }

    // Simplified centerline for smooth UI rendering, preserving exact endpoints
    const simplified = turf.simplify(fullLine, { tolerance: 0.00005, highQuality: true });
    const displayCoords = simplified.geometry.coordinates.map(([lon, lat]) => [
        Number(lon.toFixed(6)),
        Number(lat.toFixed(6))
    ]);
    displayCoords[0] = wgsCoordsNorthToSouth[0];
    displayCoords[displayCoords.length - 1] = wgsCoordsNorthToSouth[wgsCoordsNorthToSouth.length - 1];

    // 5. Reconstruct connections to Linha do Norte (ST6 Aveiro spur + ST5 Contumil tie-in)
    const st6Coords = extractSt6AveiroConnection(st2Tiks, st2Text);
    const st5NorthCoords = extractSt5NorthTieIn(st5All, wgsCoordsNorthToSouth[0]);

    const simplifyConnection = (coords) => {
        const line = turf.lineString(coords);
        const simp = turf.simplify(line, { tolerance: 0.00005, highQuality: true });
        const out = simp.geometry.coordinates.map(([lon, lat]) => [
            Number(lon.toFixed(6)),
            Number(lat.toFixed(6))
        ]);
        out[0] = coords[0];
        out[out.length - 1] = coords[coords.length - 1];
        return out;
    };

    const fullConnections = {
        type: 'FeatureCollection',
        features: [
            {
                type: 'Feature',
                properties: {
                    id: 'st6-aveiro-linha-norte',
                    name: {
                        pt: 'Ligação à Linha do Norte · Aveiro (ST6)',
                        en: 'Northern Line Connection · Aveiro (ST6)'
                    }
                },
                geometry: { type: 'LineString', coordinates: st6Coords }
            },
            {
                type: 'Feature',
                properties: {
                    id: 'st5-campanha-linha-norte',
                    name: {
                        pt: 'Ligação à Linha do Norte · Contumil (ST5)',
                        en: 'Northern Line Connection · Contumil (ST5)'
                    }
                },
                geometry: { type: 'LineString', coordinates: st5NorthCoords }
            }
        ]
    };

    const connections = {
        type: 'FeatureCollection',
        features: fullConnections.features.map((feat) => ({
            ...feat,
            geometry: {
                type: 'LineString',
                coordinates: simplifyConnection(feat.geometry.coordinates)
            }
        }))
    };

    // 6. +-800m corridor buffer polygon and bounds covering mainline + Linha do Norte connections
    const bufferInputs = turf.featureCollection([
        fullLine,
        ...fullConnections.features
    ]);
    const bufferedFc = turf.buffer(bufferInputs, BUFFER_METERS / 1000, {
        units: 'kilometers',
        steps: 10
    });
    let rawBuffer = bufferedFc.features[0];
    if (bufferedFc.features.length > 1) {
        try {
            rawBuffer = turf.union(bufferedFc) || bufferedFc.features[0];
        } catch {
            const polyRings = bufferedFc.features.flatMap((f) =>
                f.geometry.type === 'Polygon'
                    ? [f.geometry.coordinates]
                    : f.geometry.coordinates
            );
            rawBuffer = turf.multiPolygon(polyRings);
        }
    }
    const simplifiedBuffer = turf.simplify(rawBuffer, { tolerance: 0.0002, highQuality: true });
    const bounds = turf.bbox(rawBuffer).map((n) => Number(n.toFixed(6)));

    // 7. Curated POIs + ALL RECAPE Viadutos & Pontes snapped to exact North -> South PK
    const [
        cmcFeats,
        tunelOiaFeats,
        fregFeatures,
        st5ViadFeats,
        st4OaFeats,
        st3OaFeats,
        st2OaFeats,
        st1OaFeats
    ] = await Promise.all([
        readShapefileFromZip(aneInner, 'BASES/1_SHP_Tracado/ST2/CentroManComboios'),
        readShapefileFromZip(aneInner, 'BASES/1_SHP_Tracado/ST1/Tunel'),
        readShapefileFromZip(aneInner, 'BASES/01_Enquadramento/Freguesias'),
        readShapefileFromZip(aneInner, 'BASES/1_SHP_Tracado/Estacao_Viaduto_Campanha/NovoTracadoViadCampanha'),
        readShapefileFromZip(aneInner, 'BASES/1_SHP_Tracado/ST4/OA4'),
        readShapefileFromZip(aneInner, 'BASES/1_SHP_Tracado/ST3/OA'),
        readShapefileFromZip(aneInner, 'BASES/1_SHP_Tracado/ST2/OA'),
        readShapefileFromZip(aneInner, 'BASES/1_SHP_Tracado/ST1/OA')
    ]);

    const campanhaFeats = st5All.filter((f) => f.properties?.LAYER === 'T-VIA-CAIS');
    const tunelGaiaFeats = st4EmergFeats.filter((f) => f.properties?.LAYER === 'GAuxiliar');
    if (campanhaFeats.length === 0 || santoOvidioFeats.length === 0 || tunelGaiaFeats.length === 0) {
        throw new Error('Missing expected AX15 RECAPE POI features for ST4/ST5');
    }

    const parishes = fregFeatures
        .map((f) => ({
            locality: normalizeLocality(
                f.properties?.freguesia || f.properties?.designacao,
                f.properties?.municipio
            ),
            geom: geometryToWgs84Feature(f.geometry)
        }))
        .filter((p) => p.geom);

    const findLocality = (coord) => {
        const pt = turf.point(coord);
        for (const parish of parishes) {
            if (turf.booleanPointInPolygon(pt, parish.geom)) {
                return parish.locality;
            }
        }
        return 'LAV';
    };

    const rawOas = [];
    for (const [stLabel, feats] of [
        ['ST5', st5ViadFeats],
        ['ST4', st4OaFeats],
        ['ST3', st3OaFeats],
        ['ST2', st2OaFeats],
        ['ST1', st1OaFeats]
    ]) {
        for (const feat of feats) {
            const wgsGeom = geometryToWgs84Feature(feat.geometry);
            if (!wgsGeom) continue;
            const c = turf
                .centroid(wgsGeom)
                .geometry.coordinates.map((n) => Number(n.toFixed(6)));
            const oaBbox = turf.bbox(wgsGeom);
            const spanM = Math.max(
                1,
                Math.round(
                    turf.distance(
                        turf.point([oaBbox[0], oaBbox[1]]),
                        turf.point([oaBbox[2], oaBbox[3]]),
                        { units: 'meters' }
                    )
                )
            );
            rawOas.push({ stLabel, c, spanM });
        }
    }

    // Merge twin left/right decks whose centroids are within 150 m
    const mergedOas = [];
    for (const oa of rawOas) {
        const existing = mergedOas.find(
            (m) => turf.distance(turf.point(m.c), turf.point(oa.c), { units: 'meters' }) < 150
        );
        if (existing) {
            existing.c = [
                Number(((existing.c[0] + oa.c[0]) / 2).toFixed(6)),
                Number(((existing.c[1] + oa.c[1]) / 2).toFixed(6))
            ];
            existing.spanM = Math.max(existing.spanM, oa.spanM);
        } else {
            mergedOas.push({ ...oa });
        }
    }

    const enrichedOas = mergedOas
        .map((oa) => {
            const snapped = turf.nearestPointOnLine(fullLine, turf.point(oa.c), {
                units: 'kilometers'
            });
            const distM = snapped.properties.dist * 1000;
            const branch = distM > 150 ? 'st6' : 'main';
            const pk = Number(snapped.properties.location.toFixed(2));
            const locality = oa.stLabel === 'ST5' ? 'Campanhã' : findLocality(oa.c);
            const kind = oa.spanM >= 100 ? 'viaduct' : 'bridge';
            return { ...oa, pk, branch, locality, kind };
        })
        .sort((a, b) => a.pk - b.pk);

    // Group by (locality, kind, branch) to disambiguate duplicate names cleanly N -> S
    const groupCounts = new Map();
    const groupTotals = new Map();
    for (const oa of enrichedOas) {
        const key = `${oa.locality}::${oa.kind}::${oa.branch}`;
        groupTotals.set(key, (groupTotals.get(key) || 0) + 1);
    }

    const oaPois = enrichedOas.map((oa) => {
        const key = `${oa.locality}::${oa.kind}::${oa.branch}`;
        const totalInGroup = groupTotals.get(key) || 1;
        const idxInGroup = (groupCounts.get(key) || 0) + 1;
        groupCounts.set(key, idxInGroup);

        let suffix = '';
        if (totalInGroup === 2) {
            suffix = idxInGroup === 1 ? ' Norte' : ' Sul';
        } else if (totalInGroup > 2) {
            suffix = ` ${idxInGroup}`;
        }
        const suffixEn =
            suffix === ' Norte' ? ' North' : suffix === ' Sul' ? ' South' : suffix;
        const branchTag = oa.branch === 'st6' ? ' · ST6' : '';

        const lenPt = formatStructureLength(oa.spanM, 'pt');
        const lenEn = formatStructureLength(oa.spanM, 'en');
        const ptPrefix = oa.kind === 'viaduct' ? 'Viaduto de' : 'Ponte de';
        const enType = oa.kind === 'viaduct' ? 'Viaduct' : 'Bridge';

        const baseSlug = `${oa.kind === 'viaduct' ? 'viaduto' : 'ponte'}-${slugifyAscii(oa.locality)}${oa.branch === 'st6' ? '-st6' : ''}`;
        const id = totalInGroup > 1 ? `${baseSlug}-${idxInGroup}` : baseSlug;

        return {
            id,
            kind: oa.kind,
            pk: oa.pk,
            coordinates: oa.c,
            lengthMeters: oa.spanM,
            branch: oa.branch,
            featured: oa.spanM >= 1000 || id === 'viaduto-campanha',
            label: {
                pt: `${ptPrefix} ${oa.locality}${suffix}${branchTag} (${lenPt})`,
                en: `${oa.locality}${suffixEn} ${enType}${branchTag} (${lenEn})`
            }
        };
    });

    const findKmSt = (prefix) => {
        const feat = kmStFeatures.find((f) => String(f.properties?.['ST Inicio'] || '').startsWith(prefix));
        if (!feat) throw new Error(`Missing Km_ST feature starting with ${prefix}`);
        return toWgs84(feat.geometry.coordinates);
    };

    const rawLandmarkPois = [
        {
            id: 'ligacao-campanha-ln',
            kind: 'junction',
            coordinates: st5NorthCoords.at(-1),
            branch: 'st5-ln',
            featured: false,
            label: {
                pt: 'Ligação à Linha do Norte · Contumil',
                en: 'Northern Line Connection · Contumil'
            }
        },
        {
            id: 'campanha',
            kind: 'station',
            coordinates: centroidWgs84(campanhaFeats),
            branch: 'main',
            featured: true,
            label: { pt: 'Estação de Porto-Campanhã', en: 'Porto-Campanhã Station' }
        },
        {
            id: 'ponte-douro',
            kind: 'bridge',
            coordinates: [-8.591701, 41.141],
            snapToLine: true,
            branch: 'main',
            featured: true,
            label: { pt: 'Nova Ponte sobre o Douro', en: 'New Douro Rail Bridge' }
        },
        {
            id: 'santo-ovidio',
            kind: 'station',
            coordinates: centroidWgs84(santoOvidioFeats),
            branch: 'main',
            featured: true,
            label: { pt: 'Estação de Santo Ovídio (VNG)', en: 'Santo Ovídio Station (VNG)' }
        },
        {
            id: 'tunel-gaia',
            kind: 'tunnel',
            coordinates: centroidWgs84(tunelGaiaFeats),
            branch: 'main',
            featured: true,
            label: { pt: 'Túnel de Vila Nova de Gaia', en: 'Vila Nova de Gaia Tunnel' }
        },
        {
            id: 'st4-st3',
            kind: 'subtroco',
            coordinates: findKmSt('ST4'),
            branch: 'main',
            featured: true,
            label: { pt: 'Transição ST4 / ST3 · Feira', en: 'ST4 / ST3 Boundary · Feira' }
        },
        {
            id: 'st3-st2',
            kind: 'subtroco',
            coordinates: findKmSt('ST3'),
            branch: 'main',
            featured: true,
            label: { pt: 'Transição ST3 / ST2 · Estarreja', en: 'ST3 / ST2 Boundary · Estarreja' }
        },
        {
            id: 'cmc-aveiro',
            kind: 'depot',
            coordinates: centroidWgs84(cmcFeats),
            branch: 'main',
            featured: true,
            label: { pt: 'Centro de Manutenção de Comboios', en: 'Train Maintenance Depot' }
        },
        {
            id: 'bifurcacao-aveiro',
            kind: 'junction',
            coordinates: st6Coords[0],
            snapToLine: true,
            branch: 'main',
            featured: true,
            label: { pt: 'Bifurcação de Aveiro (ST6)', en: 'Aveiro Spur Junction (ST6)' }
        },
        {
            id: 'ligacao-aveiro-ln',
            kind: 'junction',
            coordinates: st6Coords.at(-1),
            branch: 'st6',
            featured: true,
            label: {
                pt: 'Ligação à Linha do Norte · Aveiro (ST6)',
                en: 'Northern Line Connection · Aveiro (ST6)'
            }
        },
        {
            id: 'st2-st1',
            kind: 'subtroco',
            coordinates: findKmSt('ST2'),
            branch: 'main',
            featured: true,
            label: { pt: 'Transição ST2 / ST1 · Aveiro', en: 'ST2 / ST1 Boundary · Aveiro' }
        },
        {
            id: 'tunel-oia',
            kind: 'tunnel',
            coordinates: centroidWgs84(tunelOiaFeats),
            branch: 'main',
            featured: true,
            label: { pt: 'Túnel de Oiã (ST1)', en: 'Oiã Tunnel (ST1)' }
        },
        {
            id: 'oia',
            kind: 'junction',
            coordinates: findKmSt('ST1'),
            branch: 'main',
            featured: true,
            label: {
                pt: 'Ligação à Linha do Norte · Oiã',
                en: 'Northern Line Connection · Oiã'
            }
        }
    ];

    const landmarkPois = rawLandmarkPois.map((poi) => {
        const snapped = turf.nearestPointOnLine(fullLine, turf.point(poi.coordinates), {
            units: 'kilometers'
        });
        const pk = Number(snapped.properties.location.toFixed(2));
        const coords = poi.snapToLine
            ? snapped.geometry.coordinates.map((n) => Number(n.toFixed(6)))
            : poi.coordinates;
        return {
            id: poi.id,
            kind: poi.kind,
            pk,
            coordinates: coords,
            branch: poi.branch,
            featured: poi.featured,
            label: poi.label
        };
    });

    const pois = [...landmarkPois, ...oaPois].sort((a, b) => a.pk - b.pk);

    // 8. Compute minimal covering XYZ tiles for z11..z14 (mainline + Linha do Norte connections)
    const mercatorSegments = [
        ...lineStringToMercatorSegments(wgsCoordsNorthToSouth),
        ...fullConnections.features.flatMap((f) =>
            lineStringToMercatorSegments(f.geometry.coordinates)
        )
    ];
    const coveringTiles = computeCoveringTiles(bounds, mercatorSegments, BUFFER_METERS);
    const tileCounts = Object.fromEntries(
        Object.entries(coveringTiles).map(([z, list]) => [z, list.length])
    );
    const totalTiles = Object.values(tileCounts).reduce((sum, n) => sum + n, 0);

    // 9. Write outputs
    await fs.mkdir(OUT_DIR, { recursive: true });

    const corridorPayload = {
        id: 'ppp1',
        name: {
            pt: 'PPP1 · Porto (Campanhã) – Oiã',
            en: 'PPP1 · Porto (Campanhã) – Oiã'
        },
        direction: 'north-to-south',
        totalLengthKm,
        bufferMeters: BUFFER_METERS,
        innerSolidMeters: INNER_SOLID_METERS,
        minZoom: 11,
        maxZoom: 14,
        bounds,
        centerline: {
            type: 'Feature',
            properties: { id: 'ppp1-centerline' },
            geometry: {
                type: 'LineString',
                coordinates: displayCoords
            }
        },
        fullCenterline: {
            type: 'Feature',
            properties: { id: 'ppp1-centerline-full' },
            geometry: {
                type: 'LineString',
                coordinates: wgsCoordsNorthToSouth
            }
        },
        connections,
        fullConnections,
        bufferPolygon: {
            type: 'Feature',
            properties: { id: 'ppp1-buffer-800m' },
            geometry: simplifiedBuffer.geometry
        },
        pois,
        tileCounts,
        coveringTiles
    };

    const corridorPath = path.join(OUT_DIR, 'corridor-ppp1.json');
    await fs.writeFile(corridorPath, JSON.stringify(corridorPayload, null, 2));

    const manifestPath = path.join(OUT_DIR, 'manifest.json');
    let existingMonths = [];
    try {
        const existing = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
        if (Array.isArray(existing.months)) {
            existingMonths = existing.months;
        }
    } catch {
        // manifest does not exist yet
    }

    const manifestPayload = {
        version: 1,
        updatedAt: new Date().toISOString(),
        defaultCorridorId: 'ppp1',
        corridors: [
            {
                id: 'ppp1',
                name: corridorPayload.name,
                corridorUrl: 'corridor-ppp1.json',
                direction: 'north-to-south',
                totalLengthKm,
                bounds,
                minZoom: 11,
                maxZoom: 14,
                pois
            }
        ],
        months: existingMonths
    };

    await fs.writeFile(manifestPath, JSON.stringify(manifestPayload, null, 2));

    console.log(`Corridor PPP1 built successfully:`);
    console.log(`  Start (PK 0.0, Porto-Campanhã): [${wgsCoordsNorthToSouth[0].join(', ')}]`);
    console.log(
        `  End   (PK ${totalLengthKm}, Oiã): [${wgsCoordsNorthToSouth[wgsCoordsNorthToSouth.length - 1].join(', ')}]`
    );
    console.log(`  Vertices: ${wgsCoordsNorthToSouth.length} full, ${displayCoords.length} display (max junction gap ${maxJunctionGap.toFixed(1)} m, max tangent ${maxSegmentMeters.toFixed(1)} m)`);
    console.log(`  POIs (${pois.length}): ${pois.map((p) => `${p.id}@PK${p.pk}`).join(', ')}`);
    console.log(
        `  Covering tiles (±${BUFFER_METERS} m): z11=${tileCounts['11']}, z12=${tileCounts['12']}, z13=${tileCounts['13']}, z14=${tileCounts['14']} (total=${totalTiles})`
    );
}

await main();
