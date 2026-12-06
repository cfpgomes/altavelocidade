import { z } from 'zod';
import { format, isValid, parseISO } from 'date-fns';

export const isHttpUrl = (value) => {
    if (typeof value !== 'string' || value.trim() === '') return false;
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        return false;
    }
};

export const isIsoDate = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = parseISO(value);
    return isValid(parsed) && format(parsed, 'yyyy-MM-dd') === value;
};

export const isoDateSchema = z.string().refine(isIsoDate, 'date must be a valid YYYY-MM-DD ISO date');

export const localizedTextSchema = z.object({
    pt: z.string().trim().min(1, 'must contain non-empty pt text'),
    en: z.string().trim().min(1, 'must contain non-empty en text')
});

export const siteSchema = z.object({
    title: localizedTextSchema,
    subtitle: localizedTextSchema,
    legendTitle: localizedTextSchema,
    gantt: z.object({
        initial: localizedTextSchema,
        actual: localizedTextSchema,
        today: localizedTextSchema
    }),
    chartRange: z.object({
        start: isoDateSchema,
        end: isoDateSchema
    })
});

export const chapterSchema = z.object({
    id: z.string().trim().min(1, 'missing id'),
    displayOrder: z.number().int().positive('displayOrder must be a positive integer'),
    title: localizedTextSchema,
    subtitle: localizedTextSchema,
    hasSignalingReadiness: z.boolean().optional()
});

export const trackSchema = z.object({
    id: z.string().trim().min(1, 'missing track id'),
    label: localizedTextSchema
});

export const projectDetailSchema = z.object({
    label: localizedTextSchema,
    value: z.string().trim().min(1, 'missing detail value')
});

export const plannedScheduleSchema = z.object({
    start: isoDateSchema,
    end: isoDateSchema
});

export const rollingStockUnitStatusSchema = z.object({
    tier: z.enum(['base', 'option']),
    unitNumber: z.number().int().positive(),
    status: z.enum(['not_started', 'manufacturing', 'testing', 'delivered']),
    note: localizedTextSchema.optional()
});

export const rollingStockSchema = z.object({
    baseUnits: z.number().int().positive(),
    optionUnits: z.number().int().nonnegative(),
    carsPerUnit: z.number().int().positive(),
    unitLengthLabel: localizedTextSchema,
    unitStatuses: z.array(rollingStockUnitStatusSchema).optional()
});

export const signalingCoverageSchema = z.object({
    projectIds: z.array(z.string().trim().min(1)).min(1),
    conventionalScope: localizedTextSchema.optional()
});

export const projectSchema = z.object({
    id: z.string().trim().min(1, 'missing id'),
    chapterId: z.string().trim().min(1, 'missing chapterId'),
    displayOrder: z.number().int().positive('displayOrder must be a positive integer'),
    title: localizedTextSchema,
    description: localizedTextSchema,
    details: z.array(projectDetailSchema),
    plannedSchedule: plannedScheduleSchema,
    statusOverrideId: z.string().trim().min(1).optional(),
    tracks: z.array(trackSchema).min(1).optional(),
    rollingStock: rollingStockSchema.optional(),
    signalingCoverage: signalingCoverageSchema.optional(),
    map: z.object({
        route: z.boolean({ message: 'map.route must be boolean' }),
        signal: z.string().trim().min(1).optional()
    })
});

export const mapHitboxSchema = z.object({
    x: z.number(),
    y: z.number(),
    width: z.number().positive(),
    height: z.number().positive()
});

export const mapRouteSchema = z.object({
    projectId: z.string().trim().min(1, 'missing projectId'),
    pathD: z.string().trim().min(1, 'missing pathD'),
    hitboxes: z.array(mapHitboxSchema).min(1),
    dashed: z.boolean().optional(),
    thin: z.boolean().optional()
});

export const mapSignalSchema = z.object({
    projectId: z.string().trim().min(1, 'missing projectId'),
    x: z.number(),
    y: z.number(),
    overlayPathD: z.string().trim().min(1).optional()
});

export const mapStationSchema = z.object({
    id: z.string().trim().min(1, 'missing station id'),
    label: z.string().trim().min(1, 'missing station label'),
    cx: z.number(),
    cy: z.number(),
    labelOffsetY: z.number().optional(),
    projectIds: z.array(z.string().trim().min(1)).min(1)
});

export const mapSchema = z.object({
    routes: z.array(mapRouteSchema),
    signals: z.array(mapSignalSchema),
    stations: z.array(mapStationSchema)
});

export const statusSchema = z.object({
    id: z.string().trim().min(1, 'missing id'),
    color: z.string().trim().min(1, 'missing color'),
    ui: z.string().trim().min(1, 'missing ui classes'),
    label: localizedTextSchema,
    legendOrder: z.number().int().positive('legendOrder must be a positive integer'),
    signalLightMode: z.enum(['all', 'first', 'middle', 'last'])
});

export const milestoneSchema = z.object({
    id: z.string().trim().min(1, 'missing id'),
    projectId: z.string().trim().min(1, 'missing projectId'),
    trackId: z.string().trim().min(1).optional(),
    date: isoDateSchema,
    kind: z.string().trim().min(1, 'missing kind'),
    label: localizedTextSchema,
    predicted: z.boolean({ message: 'predicted must be boolean' }),
    source: z.string().nullable()
});

export const intervalSchema = z.object({
    id: z.string().trim().min(1, 'missing id'),
    projectId: z.string().trim().min(1, 'missing projectId'),
    trackId: z.string().trim().min(1).optional(),
    statusTypeId: z.string().trim().min(1, 'missing statusTypeId'),
    startMilestoneId: z.string().trim().min(1, 'missing startMilestoneId'),
    endMilestoneId: z.string().trim().min(1, 'missing endMilestoneId'),
    containedMilestoneIds: z.array(z.string().trim().min(1)).default([]),
    label: localizedTextSchema.optional()
});

export const projectsFileSchema = z.object({
    $schema: z.string().optional(),
    site: siteSchema,
    chapters: z.array(chapterSchema),
    projects: z.array(projectSchema),
    map: mapSchema
});

export const statusesFileSchema = z.object({
    $schema: z.string().optional(),
    statuses: z.array(statusSchema)
});

export const milestonesFileSchema = z.object({
    $schema: z.string().optional(),
    milestones: z.array(milestoneSchema)
});

export const intervalsFileSchema = z.object({
    $schema: z.string().optional(),
    intervals: z.array(intervalSchema)
});

const COLLECTION_ENTITY_MAP = {
    chapters: 'chapter',
    projects: 'project',
    statuses: 'status',
    milestones: 'milestone',
    intervals: 'interval'
};

const addDuplicateIdIssues = (records, pathPrefix, ctx, keyField = 'id') => {
    const seen = new Set();
    records.forEach((record, index) => {
        const value = record?.[keyField];
        if (!value) return;
        if (seen.has(value)) {
            ctx.addIssue({
                code: 'custom',
                path: [...pathPrefix, index, keyField],
                message: `duplicate ${keyField}`
            });
        }
        seen.add(value);
    });
};

export const canonicalDataSchema = z.object({
    site: siteSchema,
    chapters: z.array(chapterSchema),
    projects: z.array(projectSchema),
    map: mapSchema,
    statuses: z.array(statusSchema),
    milestones: z.array(milestoneSchema),
    intervals: z.array(intervalSchema)
}).superRefine((data, ctx) => {
    addDuplicateIdIssues(data.chapters, ['chapters'], ctx);
    addDuplicateIdIssues(data.projects, ['projects'], ctx);
    addDuplicateIdIssues(data.statuses, ['statuses'], ctx);
    addDuplicateIdIssues(data.milestones, ['milestones'], ctx);
    addDuplicateIdIssues(data.intervals, ['intervals'], ctx);
    addDuplicateIdIssues(data.map.routes, ['map', 'routes'], ctx, 'projectId');
    addDuplicateIdIssues(data.map.signals, ['map', 'signals'], ctx, 'projectId');
    addDuplicateIdIssues(data.map.stations, ['map', 'stations'], ctx);

    if (isIsoDate(data.site.chartRange.start) && isIsoDate(data.site.chartRange.end)) {
        if (data.site.chartRange.start >= data.site.chartRange.end) {
            ctx.addIssue({
                code: 'custom',
                path: ['site', 'chartRange'],
                message: 'chartRange.start must precede chartRange.end'
            });
        }
    }

    const chapterIds = new Set(data.chapters.map((chapter) => chapter.id));
    const statusIds = new Set(data.statuses.map((status) => status.id));
    const projectMap = new Map(data.projects.map((project) => [project.id, project]));
    const projectTrackMap = new Map();

    data.projects.forEach((project, index) => {
        if (!chapterIds.has(project.chapterId)) {
            ctx.addIssue({
                code: 'custom',
                path: ['projects', index, 'chapterId'],
                message: `unknown chapterId ${project.chapterId}`
            });
        }

        if (project.statusOverrideId && !statusIds.has(project.statusOverrideId)) {
            ctx.addIssue({
                code: 'custom',
                path: ['projects', index, 'statusOverrideId'],
                message: `unknown statusOverrideId ${project.statusOverrideId}`
            });
        }

        if (
            isIsoDate(project.plannedSchedule.start) &&
            isIsoDate(project.plannedSchedule.end) &&
            project.plannedSchedule.start >= project.plannedSchedule.end
        ) {
            ctx.addIssue({
                code: 'custom',
                path: ['projects', index, 'plannedSchedule'],
                message: 'plannedSchedule.start must precede plannedSchedule.end'
            });
        }

        if (project.tracks) {
            addDuplicateIdIssues(project.tracks, ['projects', index, 'tracks'], ctx);
            projectTrackMap.set(project.id, new Set(project.tracks.map((track) => track.id)));
        }

        if (project.rollingStock?.unitStatuses) {
            const seenUnits = new Set();
            project.rollingStock.unitStatuses.forEach((unitEntry, unitIdx) => {
                const maxUnits = unitEntry.tier === 'base'
                    ? project.rollingStock.baseUnits
                    : project.rollingStock.optionUnits;

                if (unitEntry.unitNumber > maxUnits) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['projects', index, 'rollingStock', 'unitStatuses', unitIdx, 'unitNumber'],
                        message: `unitNumber ${unitEntry.unitNumber} exceeds ${unitEntry.tier}Units (${maxUnits})`
                    });
                }

                const unitKey = `${unitEntry.tier}:${unitEntry.unitNumber}`;
                if (seenUnits.has(unitKey)) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['projects', index, 'rollingStock', 'unitStatuses', unitIdx],
                        message: `duplicate rolling stock unit entry for ${unitKey}`
                    });
                }
                seenUnits.add(unitKey);
            });
        }

        if (project.signalingCoverage) {
            const seenCovered = new Set();
            project.signalingCoverage.projectIds.forEach((coveredId, coveredIdx) => {
                if (coveredId === project.id) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['projects', index, 'signalingCoverage', 'projectIds', coveredIdx],
                        message: `project ${project.id} cannot reference itself in signalingCoverage`
                    });
                    return;
                }
                if (seenCovered.has(coveredId)) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['projects', index, 'signalingCoverage', 'projectIds', coveredIdx],
                        message: `duplicate covered projectId ${coveredId} in signalingCoverage`
                    });
                    return;
                }
                seenCovered.add(coveredId);
                if (!projectMap.has(coveredId)) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['projects', index, 'signalingCoverage', 'projectIds', coveredIdx],
                        message: `unknown projectId ${coveredId} in signalingCoverage`
                    });
                }
            });
        }
    });

    const milestoneMap = new Map();
    const milestonesByGroup = new Map();

    data.milestones.forEach((milestone, index) => {
        if (!milestoneMap.has(milestone.id)) {
            milestoneMap.set(milestone.id, milestone);
        }

        const project = projectMap.get(milestone.projectId);
        if (!project) {
            ctx.addIssue({
                code: 'custom',
                path: ['milestones', index, 'projectId'],
                message: `unknown projectId ${milestone.projectId}`
            });
        } else if (milestone.trackId) {
            const validTracks = projectTrackMap.get(project.id);
            if (!validTracks || !validTracks.has(milestone.trackId)) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['milestones', index, 'trackId'],
                    message: `unknown trackId ${milestone.trackId} for project ${project.id}`
                });
            }
        }

        if (milestone.predicted === false && !isHttpUrl(milestone.source)) {
            ctx.addIssue({
                code: 'custom',
                path: ['milestones', index, 'source'],
                message: 'confirmed milestones require an absolute HTTP(S) source'
            });
        }

        if (milestone.predicted === true && milestone.source !== null && !isHttpUrl(milestone.source)) {
            ctx.addIssue({
                code: 'custom',
                path: ['milestones', index, 'source'],
                message: 'predicted source must be null or an absolute HTTP(S) URL'
            });
        }

        const groupKey = `${milestone.projectId}::${milestone.trackId || '__default__'}`;
        const list = milestonesByGroup.get(groupKey) || [];
        list.push({ milestone, index });
        milestonesByGroup.set(groupKey, list);
    });

    for (const [groupKey, entries] of milestonesByGroup) {
        const [projectId, trackId] = groupKey.split('::');
        if (!projectMap.has(projectId)) continue;
        if (!entries.every(({ milestone }) => isIsoDate(milestone.date))) continue;

        for (let i = 1; i < entries.length; i += 1) {
            if (entries[i].milestone.date < entries[i - 1].milestone.date) {
                const projectIndex = data.projects.findIndex((p) => p.id === projectId);
                const trackLabel = trackId === '__default__' ? '' : ` on track ${trackId}`;
                ctx.addIssue({
                    code: 'custom',
                    path: ['projects', projectIndex >= 0 ? projectIndex : 0, 'milestones'],
                    message: `milestones${trackLabel} must be in chronological order (${entries[i].milestone.id} at ${entries[i].milestone.date} precedes ${entries[i - 1].milestone.date})`
                });
                break;
            }
        }
    }

    data.intervals.forEach((interval, index) => {
        const project = projectMap.get(interval.projectId);
        if (!project) {
            ctx.addIssue({
                code: 'custom',
                path: ['intervals', index, 'projectId'],
                message: `unknown projectId ${interval.projectId}`
            });
        } else {
            const validTracks = projectTrackMap.get(project.id);
            if (validTracks && !interval.trackId) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['intervals', index, 'trackId'],
                    message: `trackId is required for multi-track project ${project.id}`
                });
            } else if (interval.trackId && (!validTracks || !validTracks.has(interval.trackId))) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['intervals', index, 'trackId'],
                    message: `unknown trackId ${interval.trackId} for project ${project.id}`
                });
            }
        }

        if (!statusIds.has(interval.statusTypeId)) {
            ctx.addIssue({
                code: 'custom',
                path: ['intervals', index, 'statusTypeId'],
                message: `unknown statusTypeId ${interval.statusTypeId}`
            });
        }

        const startMilestone = milestoneMap.get(interval.startMilestoneId);
        const endMilestone = milestoneMap.get(interval.endMilestoneId);

        if (!startMilestone) {
            ctx.addIssue({
                code: 'custom',
                path: ['intervals', index, 'startMilestoneId'],
                message: `unknown startMilestoneId ${interval.startMilestoneId}`
            });
        } else {
            if (startMilestone.projectId !== interval.projectId) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['intervals', index, 'startMilestoneId'],
                    message: `startMilestone ${startMilestone.id} belongs to project ${startMilestone.projectId}, expected ${interval.projectId}`
                });
            }
            if ((startMilestone.trackId || null) !== (interval.trackId || null)) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['intervals', index, 'startMilestoneId'],
                    message: `startMilestone ${startMilestone.id} track mismatch`
                });
            }
        }

        if (!endMilestone) {
            ctx.addIssue({
                code: 'custom',
                path: ['intervals', index, 'endMilestoneId'],
                message: `unknown endMilestoneId ${interval.endMilestoneId}`
            });
        } else {
            if (endMilestone.projectId !== interval.projectId) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['intervals', index, 'endMilestoneId'],
                    message: `endMilestone ${endMilestone.id} belongs to project ${endMilestone.projectId}, expected ${interval.projectId}`
                });
            }
            if ((endMilestone.trackId || null) !== (interval.trackId || null)) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['intervals', index, 'endMilestoneId'],
                    message: `endMilestone ${endMilestone.id} track mismatch`
                });
            }
        }

        if (
            startMilestone &&
            endMilestone &&
            isIsoDate(startMilestone.date) &&
            isIsoDate(endMilestone.date) &&
            startMilestone.date >= endMilestone.date
        ) {
            ctx.addIssue({
                code: 'custom',
                path: ['intervals', index, 'endMilestoneId'],
                message: `startMilestone (${startMilestone.date}) must precede endMilestone (${endMilestone.date})`
            });
        }

        const seenContained = new Set();
        (interval.containedMilestoneIds || []).forEach((containedId, cIndex) => {
            if (seenContained.has(containedId)) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['intervals', index, 'containedMilestoneIds', cIndex],
                    message: `duplicate contained milestone ${containedId}`
                });
                return;
            }
            seenContained.add(containedId);

            if (containedId === interval.startMilestoneId || containedId === interval.endMilestoneId) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['intervals', index, 'containedMilestoneIds', cIndex],
                    message: `contained milestone ${containedId} must not duplicate boundary start/end milestone`
                });
                return;
            }

            const contained = milestoneMap.get(containedId);
            if (!contained) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['intervals', index, 'containedMilestoneIds', cIndex],
                    message: `unknown contained milestone ${containedId}`
                });
                return;
            }

            if (contained.projectId !== interval.projectId) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['intervals', index, 'containedMilestoneIds', cIndex],
                    message: `contained milestone ${containedId} belongs to project ${contained.projectId}, expected ${interval.projectId}`
                });
            }

            if ((contained.trackId || null) !== (interval.trackId || null)) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['intervals', index, 'containedMilestoneIds', cIndex],
                    message: `contained milestone ${containedId} track mismatch`
                });
            }

            if (
                startMilestone &&
                endMilestone &&
                isIsoDate(startMilestone.date) &&
                isIsoDate(endMilestone.date) &&
                isIsoDate(contained.date) &&
                (contained.date < startMilestone.date || contained.date > endMilestone.date)
            ) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['intervals', index, 'containedMilestoneIds', cIndex],
                    message: `contained milestone ${containedId} (${contained.date}) falls outside [${startMilestone.date}, ${endMilestone.date}]`
                });
            }
        });
    });

    const routeProjectIds = new Set();
    data.map.routes.forEach((route, index) => {
        routeProjectIds.add(route.projectId);
        const project = projectMap.get(route.projectId);
        if (!project) {
            ctx.addIssue({
                code: 'custom',
                path: ['map', 'routes', index, 'projectId'],
                message: `unknown projectId ${route.projectId}`
            });
        } else if (!project.map.route) {
            ctx.addIssue({
                code: 'custom',
                path: ['map', 'routes', index, 'projectId'],
                message: `project ${route.projectId} has map.route=false`
            });
        }
    });

    data.projects.forEach((project, index) => {
        if (project.map.route && !routeProjectIds.has(project.id)) {
            ctx.addIssue({
                code: 'custom',
                path: ['projects', index, 'map', 'route'],
                message: `missing map route definition for project ${project.id}`
            });
        }
    });

    const signalProjectIds = new Set();
    data.map.signals.forEach((signal, index) => {
        signalProjectIds.add(signal.projectId);
        const project = projectMap.get(signal.projectId);
        if (!project) {
            ctx.addIssue({
                code: 'custom',
                path: ['map', 'signals', index, 'projectId'],
                message: `unknown projectId ${signal.projectId}`
            });
        } else if (!project.map.signal) {
            ctx.addIssue({
                code: 'custom',
                path: ['map', 'signals', index, 'projectId'],
                message: `project ${signal.projectId} does not declare map.signal`
            });
        }
    });

    data.projects.forEach((project, index) => {
        if (project.map.signal && !signalProjectIds.has(project.id)) {
            ctx.addIssue({
                code: 'custom',
                path: ['projects', index, 'map', 'signal'],
                message: `missing map signal definition for project ${project.id}`
            });
        }
    });

    data.map.stations.forEach((station, index) => {
        station.projectIds.forEach((projectId, pIndex) => {
            if (!projectMap.has(projectId)) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['map', 'stations', index, 'projectIds', pIndex],
                    message: `unknown projectId ${projectId}`
                });
            }
        });
    });
});

const formatIssue = (issue, data) => {
    const [head, second, third, ...rest] = issue.path;

    if (head === 'map' && typeof second === 'string' && typeof third === 'number') {
        const subCollection = second;
        const singular = subCollection.slice(0, -1);
        const record = data?.map?.[subCollection]?.[third];
        const entityId = record?.id || record?.projectId || third;
        const fieldPath = rest.length > 0 ? rest.join('.') : 'record';
        return `${singular} ${entityId} (${fieldPath}): ${issue.message}`;
    }

    const entityType = COLLECTION_ENTITY_MAP[head];
    if (entityType && typeof second === 'number') {
        const record = data?.[head]?.[second];
        const entityLabel = record?.id ? `${entityType} ${record.id}` : `${entityType}[${second}]`;
        const fieldParts = [third, ...rest].filter((part) => part !== undefined);
        const fieldPath = fieldParts.length > 0 ? fieldParts.join('.') : 'record';
        return `${entityLabel} (${fieldPath}): ${issue.message}`;
    }

    const pathStr = issue.path.length > 0 ? issue.path.join('.') : 'root';
    return `${pathStr}: ${issue.message}`;
};

export const validateCanonicalData = (data) => {
    const result = canonicalDataSchema.safeParse(data);
    if (result.success) {
        return { success: true, errors: [] };
    }

    return {
        success: false,
        errors: result.error.issues.map((issue) => formatIssue(issue, data))
    };
};
