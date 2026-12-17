import { z } from 'zod';

export const MONTH_KEY_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export const monthKeySchema = z
    .string()
    .regex(MONTH_KEY_REGEX, 'month must use YYYY-MM format');

export const lngLatSchema = z.tuple([
    z.number().min(-180).max(180),
    z.number().min(-90).max(90)
]);

export const bboxSchema = z
    .tuple([
        z.number().min(-180).max(180),
        z.number().min(-90).max(90),
        z.number().min(-180).max(180),
        z.number().min(-90).max(90)
    ])
    .refine(
        ([minLon, minLat, maxLon, maxLat]) => minLon < maxLon && minLat < maxLat,
        'bounds must satisfy minLon < maxLon and minLat < maxLat'
    );

export const localizedLabelSchema = z.object({
    pt: z.string().trim().min(1),
    en: z.string().trim().min(1)
});

export const satellitePoiKindSchema = z.enum([
    'station',
    'bridge',
    'tunnel',
    'depot',
    'junction',
    'subtroco',
    'viaduct'
]);

export const satellitePoiSchema = z.object({
    id: z.string().trim().min(1),
    kind: satellitePoiKindSchema,
    pk: z.number().min(0),
    coordinates: lngLatSchema,
    lengthMeters: z.number().positive().optional(),
    branch: z.string().trim().min(1).optional(),
    featured: z.boolean().optional(),
    label: localizedLabelSchema
});

export const DAY_KEY_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const satelliteAcquisitionModeSchema = z.enum(['single-pass', 'monthly-composite']);

export const satelliteMonthSchema = z.object({
    month: monthKeySchema,
    url: z.string().trim().min(1),
    sizeBytes: z.number().int().positive(),
    tileCount: z.number().int().positive(),
    generatedAt: z.string().trim().min(1),
    acquisitionAt: z
        .string()
        .trim()
        .min(1)
        .refine((v) => !Number.isNaN(Date.parse(v)), 'acquisitionAt must be a valid ISO timestamp')
        .optional(),
    acquisitionFrom: z
        .string()
        .regex(DAY_KEY_REGEX, 'acquisitionFrom must use YYYY-MM-DD format')
        .optional(),
    acquisitionTo: z
        .string()
        .regex(DAY_KEY_REGEX, 'acquisitionTo must use YYYY-MM-DD format')
        .optional(),
    acquisitionMode: satelliteAcquisitionModeSchema.optional(),
    cloudCoverPct: z.number().min(0).max(100).optional(),
    platform: z.string().trim().min(1).optional(),
    passCount: z.number().int().positive().optional()
});

export const satelliteCorridorSummarySchema = z.object({
    id: z.string().trim().min(1),
    name: localizedLabelSchema,
    corridorUrl: z.string().trim().min(1),
    direction: z.enum(['north-to-south', 'south-to-north']),
    totalLengthKm: z.number().positive(),
    bounds: bboxSchema,
    minZoom: z.number().int().min(0).max(22),
    maxZoom: z.number().int().min(0).max(22),
    pois: z.array(satellitePoiSchema)
});

export const satelliteManifestSchema = z
    .object({
        version: z.number().int().positive(),
        updatedAt: z.string().trim().min(1),
        defaultCorridorId: z.string().trim().min(1),
        corridors: z.array(satelliteCorridorSummarySchema).min(1),
        months: z.array(satelliteMonthSchema)
    })
    .superRefine((data, ctx) => {
        const corridorIds = new Set();
        data.corridors.forEach((corridor, idx) => {
            if (corridorIds.has(corridor.id)) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['corridors', idx, 'id'],
                    message: `duplicate corridor id ${corridor.id}`
                });
            }
            corridorIds.add(corridor.id);

            corridor.pois.forEach((poi, pIdx) => {
                if (poi.pk > corridor.totalLengthKm + 0.5) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['corridors', idx, 'pois', pIdx, 'pk'],
                        message: `POI ${poi.id} pk ${poi.pk} exceeds corridor length ${corridor.totalLengthKm}`
                    });
                }
            });
        });

        if (!corridorIds.has(data.defaultCorridorId)) {
            ctx.addIssue({
                code: 'custom',
                path: ['defaultCorridorId'],
                message: `defaultCorridorId ${data.defaultCorridorId} not found in corridors`
            });
        }

        const seenMonths = new Set();
        for (let i = 0; i < data.months.length; i += 1) {
            const current = data.months[i].month;
            if (seenMonths.has(current)) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['months', i, 'month'],
                    message: `duplicate month ${current}`
                });
            }
            seenMonths.add(current);
            if (i > 0 && current < data.months[i - 1].month) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['months', i, 'month'],
                    message: `months must be sorted ascending (${current} < ${data.months[i - 1].month})`
                });
            }
        }
    });

const lineStringFeatureSchema = z.object({
    type: z.literal('Feature'),
    properties: z.record(z.string(), z.unknown()).optional(),
    geometry: z.object({
        type: z.literal('LineString'),
        coordinates: z.array(lngLatSchema).min(2)
    })
});

const polygonGeometrySchema = z.object({
    type: z.enum(['Polygon', 'MultiPolygon']),
    coordinates: z.array(z.unknown()).min(1)
});

const lineStringCollectionSchema = z.object({
    type: z.literal('FeatureCollection'),
    features: z.array(lineStringFeatureSchema)
});

export const satelliteCorridorDetailSchema = z
    .object({
        id: z.string().trim().min(1),
        name: localizedLabelSchema,
        direction: z.enum(['north-to-south', 'south-to-north']),
        totalLengthKm: z.number().positive(),
        bufferMeters: z.number().positive(),
        innerSolidMeters: z.number().nonnegative(),
        minZoom: z.number().int().min(0).max(22),
        maxZoom: z.number().int().min(0).max(22),
        bounds: bboxSchema,
        centerline: lineStringFeatureSchema,
        fullCenterline: lineStringFeatureSchema.optional(),
        connections: lineStringCollectionSchema.optional(),
        fullConnections: lineStringCollectionSchema.optional(),
        bufferPolygon: z.object({
            type: z.literal('Feature'),
            properties: z.record(z.string(), z.unknown()).optional(),
            geometry: polygonGeometrySchema
        }),
        pois: z.array(satellitePoiSchema),
        tileCounts: z.record(z.string(), z.number().int().nonnegative()).optional(),
        coveringTiles: z
            .record(z.string(), z.array(z.tuple([z.number().int(), z.number().int()])))
            .optional()
    })
    .superRefine((data, ctx) => {
        if (data.innerSolidMeters > data.bufferMeters) {
            ctx.addIssue({
                code: 'custom',
                path: ['innerSolidMeters'],
                message: 'innerSolidMeters must not exceed bufferMeters'
            });
        }
        data.pois.forEach((poi, idx) => {
            if (poi.pk > data.totalLengthKm + 0.5) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['pois', idx, 'pk'],
                    message: `POI ${poi.id} pk ${poi.pk} exceeds totalLengthKm ${data.totalLengthKm}`
                });
            }
        });
    });

function formatZodIssues(error) {
    return error.issues.map((issue) => {
        const pathStr = issue.path.length > 0 ? issue.path.join('.') : 'root';
        return `${pathStr}: ${issue.message}`;
    });
}

export function validateSatelliteManifest(data) {
    const result = satelliteManifestSchema.safeParse(data);
    if (result.success) {
        return { success: true, data: result.data, errors: [] };
    }
    return { success: false, data: null, errors: formatZodIssues(result.error) };
}

export function validateSatelliteCorridor(data) {
    const result = satelliteCorridorDetailSchema.safeParse(data);
    if (result.success) {
        return { success: true, data: result.data, errors: [] };
    }
    return { success: false, data: null, errors: formatZodIssues(result.error) };
}

export function formatSatellitePlatform(platform) {
    if (!platform || typeof platform !== 'string') return 'Sentinel-2';
    const normalized = platform.trim().toLowerCase();
    if (normalized === 'sentinel-2a') return 'Sentinel-2A';
    if (normalized === 'sentinel-2b') return 'Sentinel-2B';
    if (normalized === 'sentinel-2c') return 'Sentinel-2C';
    return platform.trim();
}

export function formatAcquisitionDisplay(monthEntry, lang = 'pt') {
    if (!monthEntry || !monthEntry.month) return null;

    const isPt = lang === 'pt';
    const rawIso = monthEntry.acquisitionAt;
    const ts = typeof rawIso === 'string' ? Date.parse(rawIso) : NaN;
    const hasTs = Number.isFinite(ts);
    const fromDay = monthEntry.acquisitionFrom;
    const toDay = monthEntry.acquisitionTo;
    const hasRange =
        typeof fromDay === 'string' &&
        typeof toDay === 'string' &&
        DAY_KEY_REGEX.test(fromDay) &&
        DAY_KEY_REGEX.test(toDay);

    if (!hasTs && !hasRange) {
        return {
            pillText: monthEntry.month,
            compactText: monthEntry.month,
            exportDate: `${monthEntry.month}-XX`,
            tooltip: monthEntry.month
        };
    }

    const locale = isPt ? 'pt-PT' : 'en-GB';
    const stripDots = (s) => s.replace(/\.$/, '').replace(/\b(\p{L}+)\./gu, '$1');
    const platformLabel = formatSatellitePlatform(monthEntry.platform);
    const hasCloud =
        monthEntry.cloudCoverPct !== undefined &&
        monthEntry.cloudCoverPct !== null &&
        Number.isFinite(monthEntry.cloudCoverPct);
    const cloudSuffix = hasCloud
        ? isPt
            ? ` · ${monthEntry.cloudCoverPct}% nuvens`
            : ` · ${monthEntry.cloudCoverPct}% clouds`
        : '';

    let dayStr = '';
    let hhmm = '';
    let isoDay = '';
    if (hasTs) {
        const dt = new Date(ts);
        dayStr = stripDots(
            new Intl.DateTimeFormat(locale, {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                timeZone: 'UTC'
            }).format(dt)
        );
        hhmm = `${String(dt.getUTCHours()).padStart(2, '0')}:${String(dt.getUTCMinutes()).padStart(2, '0')}`;
        isoDay = dt.toISOString().slice(0, 10);
    }

    if (monthEntry.acquisitionMode === 'monthly-composite') {
        const passPart =
            monthEntry.passCount && monthEntry.passCount > 0
                ? isPt
                    ? `${monthEntry.passCount} passagens · `
                    : `${monthEntry.passCount} passes · `
                : '';

        if (hasRange) {
            const d1 = Number(fromDay.slice(8, 10));
            const d2 = Number(toDay.slice(8, 10));
            const year = fromDay.slice(0, 4);
            const monthShort = stripDots(
                new Intl.DateTimeFormat(locale, {
                    month: 'short',
                    timeZone: 'UTC'
                }).format(new Date(`${fromDay}T12:00:00Z`))
            );
            const rangeStr =
                fromDay.slice(0, 7) === toDay.slice(0, 7)
                    ? `${d1}–${d2} ${monthShort} ${year}`
                    : `${fromDay}..${toDay}`;
            const compactRange =
                fromDay.slice(0, 7) === toDay.slice(0, 7)
                    ? `${fromDay}..${toDay.slice(8, 10)}`
                    : `${fromDay}..${toDay}`;
            const refPart = hasTs
                ? isPt
                    ? ` · ref. ${dayStr} ${hhmm} UTC`
                    : ` · ref. ${dayStr} ${hhmm} UTC`
                : '';
            return {
                pillText: rangeStr,
                compactText: compactRange,
                exportDate: `${monthEntry.month}-XX`,
                tooltip: isPt
                    ? `${platformLabel} · Compósito ${rangeStr} (${passPart}nuvens residuais: ${hasCloud ? `${monthEntry.cloudCoverPct}%` : 'n/d'}${refPart})`
                    : `${platformLabel} · Composite ${rangeStr} (${passPart}residual clouds: ${hasCloud ? `${monthEntry.cloudCoverPct}%` : 'n/a'}${refPart})`
            };
        }

        return {
            pillText: `${monthEntry.month} · ${isPt ? 'Compósito' : 'Composite'}`,
            compactText: `${monthEntry.month} (${isPt ? 'compósito' : 'composite'})`,
            exportDate: `${monthEntry.month}-XX`,
            tooltip: isPt
                ? `${platformLabel} · Compósito mensal (${passPart}passagem mais limpa: ${dayStr} às ${hhmm} UTC${cloudSuffix})`
                : `${platformLabel} · Monthly composite (${passPart}clearest pass: ${dayStr} at ${hhmm} UTC${cloudSuffix})`
        };
    }

    return {
        pillText: `${dayStr} · ${hhmm} UTC`,
        compactText: `${isoDay} · ${hhmm} UTC`,
        exportDate: isoDay,
        tooltip: isPt
            ? `${platformLabel} · ${dayStr} às ${hhmm} UTC${cloudSuffix} (passagem única)`
            : `${platformLabel} · ${dayStr} at ${hhmm} UTC${cloudSuffix} (single pass)`
    };
}
