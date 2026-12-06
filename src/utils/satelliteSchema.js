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
    label: localizedLabelSchema
});

export const satelliteMonthSchema = z.object({
    month: monthKeySchema,
    url: z.string().trim().min(1),
    sizeBytes: z.number().int().positive(),
    tileCount: z.number().int().positive(),
    generatedAt: z.string().trim().min(1)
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
