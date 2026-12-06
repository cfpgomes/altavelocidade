import { format, getDate, getDaysInMonth, getMonth, getYear, parseISO } from 'date-fns';
import { enUS, pt } from 'date-fns/locale';
import projectsData from './projects.json' with { type: 'json' };
import statusesData from './statuses.json' with { type: 'json' };
import milestonesData from './milestones.json' with { type: 'json' };
import intervalsData from './intervals.json' with { type: 'json' };

const normalizeLang = (lang) => (lang === 'en' ? 'en' : 'pt');

export const localize = (value, lang = 'pt') => {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return value;
    const l = normalizeLang(lang);
    return value[l] || value.en || value.pt || '';
};

export const formatIsoDate = (isoDate, lang = 'pt') => (
    format(parseISO(isoDate), 'MMM yyyy', {
        locale: normalizeLang(lang) === 'pt' ? pt : enUS
    })
);

export const isoToDecimalYear = (isoDate, { inclusiveEnd = false } = {}) => {
    const parsed = parseISO(isoDate);
    const year = getYear(parsed);
    const month = getMonth(parsed);
    const day = getDate(parsed);
    const daysInMonth = getDaysInMonth(parsed);
    const dayOffset = inclusiveEnd ? day : day - 1;
    return year + (month / 12) + (dayOffset / daysInMonth / 12);
};

export const CHART_START = getYear(parseISO(projectsData.site.chartRange.start));
export const CHART_END = getYear(parseISO(projectsData.site.chartRange.end));

const statusesById = new Map(statusesData.statuses.map((status) => [status.id, status]));
const sortedStatuses = statusesData.statuses
    .slice()
    .sort((a, b) => a.legendOrder - b.legendOrder);

const chaptersById = new Map(projectsData.chapters.map((chapter) => [chapter.id, chapter]));
const sortedChapters = projectsData.chapters
    .slice()
    .sort((a, b) => a.displayOrder - b.displayOrder);

const rawProjectsById = new Map(projectsData.projects.map((project) => [project.id, project]));
const milestonesById = new Map(milestonesData.milestones.map((milestone) => [milestone.id, milestone]));

export const deriveIntervalOpacityMode = (startMilestone, endMilestone) => {
    if (!startMilestone.predicted && !endMilestone.predicted) return 'confirmed';
    if (!startMilestone.predicted && endMilestone.predicted) return 'half-predicted';
    if (startMilestone.predicted && endMilestone.predicted) return 'predicted';
    return 'predicted-start-confirmed-end';
};

export const deriveProjectStatusId = (project, projectIntervals) => {
    const confirmedStartIntervals = projectIntervals.filter((interval) => {
        const startMilestone = milestonesById.get(interval.startMilestoneId);
        return startMilestone && startMilestone.predicted === false;
    });

    if (confirmedStartIntervals.length === 0) {
        return project.statusOverrideId || 's1';
    }

    let bestInterval = confirmedStartIntervals[0];
    let bestDate = milestonesById.get(bestInterval.startMilestoneId).date;
    let bestOrder = statusesById.get(bestInterval.statusTypeId)?.legendOrder ?? 0;

    for (let i = 1; i < confirmedStartIntervals.length; i += 1) {
        const candidate = confirmedStartIntervals[i];
        const candidateDate = milestonesById.get(candidate.startMilestoneId).date;
        const candidateOrder = statusesById.get(candidate.statusTypeId)?.legendOrder ?? 0;

        if (
            candidateDate > bestDate ||
            (candidateDate === bestDate && candidateOrder > bestOrder)
        ) {
            bestInterval = candidate;
            bestDate = candidateDate;
            bestOrder = candidateOrder;
        }
    }

    return bestInterval.statusTypeId;
};

const buildRollingStockUnitList = (count, tier, unitStatuses, lang) => {
    const overridesByNumber = new Map(
        (unitStatuses || [])
            .filter((entry) => entry.tier === tier)
            .map((entry) => [entry.unitNumber, entry])
    );

    return Array.from({ length: count }, (_, idx) => {
        const unitNumber = idx + 1;
        const override = overridesByNumber.get(unitNumber);
        return {
            id: `${tier}-${unitNumber}`,
            tier,
            unitNumber,
            status: override?.status || 'not_started',
            note: override?.note ? localize(override.note, lang) : null
        };
    });
};

const normalizeStatusRecord = (status, lang) => ({
    id: status.id,
    color: status.color,
    hex: status.color,
    ui: status.ui,
    label: localize(status.label, lang),
    bilingualLabel: status.label,
    legendOrder: status.legendOrder,
    signalLightMode: status.signalLightMode
});

const normalizeMilestoneRecord = (milestone, lang) => ({
    ...milestone,
    label: localize(milestone.label, lang),
    bilingualLabel: milestone.label,
    dateLabel: formatIsoDate(milestone.date, lang)
});

const normalizeIntervalRecord = (interval, lang) => {
    const startRaw = milestonesById.get(interval.startMilestoneId);
    const endRaw = milestonesById.get(interval.endMilestoneId);
    const statusRaw = statusesById.get(interval.statusTypeId);
    const startMilestone = normalizeMilestoneRecord(startRaw, lang);
    const endMilestone = normalizeMilestoneRecord(endRaw, lang);
    const containedMilestones = (interval.containedMilestoneIds || [])
        .map((id) => milestonesById.get(id))
        .filter(Boolean)
        .map((milestone) => normalizeMilestoneRecord(milestone, lang));

    const label = interval.label
        ? localize(interval.label, lang)
        : localize(statusRaw?.label, lang);
    const bilingualLabel = interval.label || statusRaw?.label || { pt: '', en: '' };

    return {
        id: interval.id,
        projectId: interval.projectId,
        trackId: interval.trackId || null,
        statusTypeId: interval.statusTypeId,
        status: statusRaw ? normalizeStatusRecord(statusRaw, lang) : null,
        label,
        bilingualLabel,
        startMilestoneId: interval.startMilestoneId,
        endMilestoneId: interval.endMilestoneId,
        startMilestone,
        endMilestone,
        containedMilestoneIds: interval.containedMilestoneIds || [],
        containedMilestones,
        startDate: startMilestone.date,
        endDate: endMilestone.date,
        startDateLabel: startMilestone.dateLabel,
        endDateLabel: endMilestone.dateLabel,
        opacityMode: deriveIntervalOpacityMode(startRaw, endRaw),
        predicted: startRaw.predicted && endRaw.predicted
    };
};

const buildNormalizedProject = (rawProject, lang) => {
    const l = normalizeLang(lang);
    const projectMilestonesRaw = milestonesData.milestones.filter(
        (milestone) => milestone.projectId === rawProject.id
    );
    const projectIntervalsRaw = intervalsData.intervals.filter(
        (interval) => interval.projectId === rawProject.id
    );

    const statusKey = deriveProjectStatusId(rawProject, projectIntervalsRaw);
    const statusRaw = statusesById.get(statusKey) || sortedStatuses[0];
    const chapterRaw = chaptersById.get(rawProject.chapterId);

    const normalizedMilestones = projectMilestonesRaw
        .slice()
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((milestone) => normalizeMilestoneRecord(milestone, l));

    const normalizedIntervals = projectIntervalsRaw.map((interval) => normalizeIntervalRecord(interval, l));

    const tracks = rawProject.tracks
        ? rawProject.tracks.map((track) => ({
            id: track.id,
            projectId: rawProject.id,
            label: localize(track.label, l),
            bilingualLabel: track.label,
            intervals: normalizedIntervals.filter((interval) => interval.trackId === track.id),
            milestones: normalizedMilestones.filter((milestone) => milestone.trackId === track.id)
        }))
        : [
            {
                id: `${rawProject.id}-default`,
                projectId: rawProject.id,
                label: '',
                bilingualLabel: null,
                intervals: normalizedIntervals,
                milestones: normalizedMilestones
            }
        ];

    const route = projectsData.map.routes.find((item) => item.projectId === rawProject.id) || null;
    const signal = projectsData.map.signals.find((item) => item.projectId === rawProject.id) || null;

    return {
        id: rawProject.id,
        chapterId: rawProject.chapterId,
        chapter: chapterRaw
            ? {
                id: chapterRaw.id,
                displayOrder: chapterRaw.displayOrder,
                title: localize(chapterRaw.title, l),
                subtitle: localize(chapterRaw.subtitle, l)
            }
            : null,
        displayOrder: rawProject.displayOrder,
        title: localize(rawProject.title, l),
        description: localize(rawProject.description, l),
        details: (rawProject.details || []).map((detail) => ({
            label: localize(detail.label, l),
            value: detail.value
        })),
        statusKey,
        statusId: statusKey,
        status: normalizeStatusRecord(statusRaw, l),
        plannedSchedule: {
            start: rawProject.plannedSchedule.start,
            end: rawProject.plannedSchedule.end,
            startLabel: formatIsoDate(rawProject.plannedSchedule.start, l),
            endLabel: formatIsoDate(rawProject.plannedSchedule.end, l)
        },
        hasExplicitTracks: Boolean(rawProject.tracks && rawProject.tracks.length > 0),
        tracks,
        intervals: normalizedIntervals,
        milestones: normalizedMilestones,
        rollingStock: rawProject.rollingStock
            ? {
                ...rawProject.rollingStock,
                unitLengthLabel: localize(rawProject.rollingStock.unitLengthLabel, l),
                baseUnitList: buildRollingStockUnitList(
                    rawProject.rollingStock.baseUnits,
                    'base',
                    rawProject.rollingStock.unitStatuses,
                    l
                ),
                optionUnitList: buildRollingStockUnitList(
                    rawProject.rollingStock.optionUnits,
                    'option',
                    rawProject.rollingStock.unitStatuses,
                    l
                )
            }
            : null,
        signalingCoverage: rawProject.signalingCoverage
            ? {
                projectIds: rawProject.signalingCoverage.projectIds,
                coveredProjects: rawProject.signalingCoverage.projectIds
                    .map((id) => rawProjectsById.get(id))
                    .filter(Boolean)
                    .map((target) => ({
                        id: target.id,
                        chapterId: target.chapterId,
                        title: localize(target.title, l)
                    })),
                conventionalScope: rawProject.signalingCoverage.conventionalScope
                    ? localize(rawProject.signalingCoverage.conventionalScope, l)
                    : null
            }
            : null,
        map: {
            ...rawProject.map,
            routeData: route,
            signalData: signal
        }
    };
};

export const getStatuses = (lang = 'pt') => (
    sortedStatuses.map((status) => normalizeStatusRecord(status, normalizeLang(lang)))
);

export const getStatusById = (statusId, lang = 'pt') => {
    const status = statusesById.get(statusId);
    return status ? normalizeStatusRecord(status, normalizeLang(lang)) : null;
};

export const getProjectById = (projectId, lang = 'pt') => {
    const rawProject = rawProjectsById.get(projectId);
    return rawProject ? buildNormalizedProject(rawProject, normalizeLang(lang)) : null;
};

export const getNormalizedProject = getProjectById;

export const getTrackById = (projectId, trackId, lang = 'pt') => {
    const project = getProjectById(projectId, lang);
    if (!project) return null;
    return project.tracks.find((track) => track.id === trackId) || null;
};

export const getMilestoneById = (milestoneId, lang = 'pt') => {
    const milestone = milestonesById.get(milestoneId);
    return milestone ? normalizeMilestoneRecord(milestone, normalizeLang(lang)) : null;
};

export const getRouteByProjectId = (projectId) => (
    projectsData.map.routes.find((route) => route.projectId === projectId) || null
);

export const getChapters = (lang = 'pt') => {
    const l = normalizeLang(lang);
    const allProjects = projectsData.projects
        .map((project) => buildNormalizedProject(project, l))
        .sort((a, b) => a.displayOrder - b.displayOrder);

    const coveringContractsByProjectId = new Map();
    for (const project of allProjects) {
        if (!project.signalingCoverage) continue;
        for (const coveredProjectId of project.signalingCoverage.projectIds) {
            const existing = coveringContractsByProjectId.get(coveredProjectId) || [];
            existing.push(project);
            coveringContractsByProjectId.set(coveredProjectId, existing);
        }
    }

    return sortedChapters.map((chapter) => {
        const projects = allProjects.filter((project) => project.chapterId === chapter.id);
        let signalingReadiness = null;

        if (chapter.hasSignalingReadiness) {
            const items = projects.map((project) => {
                const contracts = coveringContractsByProjectId.get(project.id) || [];
                return {
                    projectId: project.id,
                    projectTitle: project.title,
                    covered: contracts.length > 0,
                    contracts: contracts.map((contract) => ({
                        id: contract.id,
                        title: contract.title,
                        statusId: contract.statusId,
                        status: contract.status
                    }))
                };
            });

            signalingReadiness = {
                items,
                coveredCount: items.filter((item) => item.covered).length,
                totalCount: items.length
            };
        }

        return {
            id: chapter.id,
            displayOrder: chapter.displayOrder,
            hasSignalingReadiness: Boolean(chapter.hasSignalingReadiness),
            title: localize(chapter.title, l),
            subtitle: localize(chapter.subtitle, l),
            projects,
            signalingReadiness
        };
    });
};

export const getMapMetadata = (lang = 'pt') => {
    const l = normalizeLang(lang);
    const projectStatusById = new Map();

    for (const rawProject of projectsData.projects) {
        const projectIntervals = intervalsData.intervals.filter(
            (interval) => interval.projectId === rawProject.id
        );
        const statusId = deriveProjectStatusId(rawProject, projectIntervals);
        const status = normalizeStatusRecord(statusesById.get(statusId) || sortedStatuses[0], l);
        projectStatusById.set(rawProject.id, { statusId, status });
    }

    return {
        routes: projectsData.map.routes.map((route) => ({
            ...route,
            ...projectStatusById.get(route.projectId)
        })),
        signals: projectsData.map.signals.map((signal) => ({
            ...signal,
            ...projectStatusById.get(signal.projectId)
        })),
        stations: projectsData.map.stations.map((station) => ({ ...station }))
    };
};

export const getNormalizedContent = (lang = 'pt') => {
    const l = normalizeLang(lang);
    const chapters = getChapters(l);
    const projects = chapters.flatMap((chapter) => chapter.projects);

    return {
        title: localize(projectsData.site.title, l),
        subtitle: localize(projectsData.site.subtitle, l),
        legendTitle: localize(projectsData.site.legendTitle, l),
        gantt: {
            initial: localize(projectsData.site.gantt.initial, l),
            actual: localize(projectsData.site.gantt.actual, l),
            today: localize(projectsData.site.gantt.today, l)
        },
        chartRange: {
            ...projectsData.site.chartRange,
            startYear: CHART_START,
            endYear: CHART_END
        },
        statuses: getStatuses(l),
        chapters,
        projects,
        map: getMapMetadata(l)
    };
};
