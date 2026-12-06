import { describe, expect, it } from 'vitest';
import projectsData from './projects.json' with { type: 'json' };
import statusesData from './statuses.json' with { type: 'json' };
import milestonesData from './milestones.json' with { type: 'json' };
import intervalsData from './intervals.json' with { type: 'json' };
import { validateCanonicalData } from './schema.js';

const clone = (value) => structuredClone(value);

const createValidFixture = () => ({
    site: {
        title: { pt: 'Título', en: 'Title' },
        subtitle: { pt: 'Subtítulo', en: 'Subtitle' },
        legendTitle: { pt: 'Legenda', en: 'Legend' },
        gantt: {
            initial: { pt: 'Inicial', en: 'Initial' },
            actual: { pt: 'Atual', en: 'Actual' },
            today: { pt: 'Hoje', en: 'Today' }
        },
        chartRange: { start: '2021-01-01', end: '2035-01-01' }
    },
    chapters: [
        {
            id: 'porto-lisboa',
            displayOrder: 1,
            title: { pt: 'Porto - Lisboa', en: 'Porto - Lisbon' },
            subtitle: { pt: 'Corredor', en: 'Corridor' }
        }
    ],
    statuses: [
        {
            id: 's1',
            color: '#64748b',
            ui: 'bg-slate-100 text-slate-700 border-slate-200',
            label: { pt: 'Estudo Prévio', en: 'Preliminary Study' },
            legendOrder: 1,
            signalLightMode: 'all'
        },
        {
            id: 's2',
            color: '#0ea5e9',
            ui: 'bg-sky-100 text-sky-700 border-sky-200',
            label: { pt: 'DIA', en: 'EIS' },
            legendOrder: 2,
            signalLightMode: 'all'
        }
    ],
    projects: [
        {
            id: 'ppp1',
            chapterId: 'porto-lisboa',
            displayOrder: 1,
            title: { pt: 'PPP1', en: 'PPP1' },
            description: { pt: 'Descrição', en: 'Description' },
            details: [{ label: { pt: 'Extensão', en: 'Length' }, value: '72 km' }],
            plannedSchedule: { start: '2025-01-01', end: '2030-12-31' },
            map: { route: true }
        },
        {
            id: 'sig',
            chapterId: 'porto-lisboa',
            displayOrder: 2,
            title: { pt: 'Sinalização', en: 'Signaling' },
            description: { pt: 'Sinais', en: 'Signals' },
            details: [{ label: { pt: 'Extensão', en: 'Coverage' }, value: 'All' }],
            plannedSchedule: { start: '2026-01-01', end: '2032-12-31' },
            tracks: [{ id: 't1', label: { pt: 'Troço 1', en: 'Track 1' } }],
            map: { route: false, signal: 'porto-lisboa' }
        }
    ],
    map: {
        routes: [
            {
                projectId: 'ppp1',
                pathD: 'M 0,0 L 10,10',
                hitboxes: [{ x: 0, y: 0, width: 10, height: 10 }]
            }
        ],
        signals: [{ projectId: 'sig', x: 100, y: 200 }],
        stations: [
            { id: 'st1', label: 'Porto', cx: 0, cy: 0, projectIds: ['ppp1'] }
        ]
    },
    milestones: [
        {
            id: 'ppp1-m1',
            projectId: 'ppp1',
            date: '2024-01-01',
            kind: 'event',
            label: { pt: 'Marco 1', en: 'Milestone 1' },
            predicted: false,
            source: 'https://example.com/news'
        },
        {
            id: 'ppp1-m2',
            projectId: 'ppp1',
            date: '2024-06-01',
            kind: 'event',
            label: { pt: 'Marco 2', en: 'Milestone 2' },
            predicted: false,
            source: 'https://example.com/news-2'
        },
        {
            id: 'ppp1-m3',
            projectId: 'ppp1',
            date: '2026-06-01',
            kind: 'event',
            label: { pt: 'Marco 3', en: 'Milestone 3' },
            predicted: true,
            source: null
        },
        {
            id: 'ppp1-m4',
            projectId: 'ppp1',
            date: '2027-01-01',
            kind: 'event',
            label: { pt: 'Marco 4', en: 'Milestone 4' },
            predicted: true,
            source: null
        },
        {
            id: 'sig-m1',
            projectId: 'sig',
            trackId: 't1',
            date: '2026-01-01',
            kind: 'event',
            label: { pt: 'Sig 1', en: 'Sig 1' },
            predicted: true,
            source: null
        },
        {
            id: 'sig-m2',
            projectId: 'sig',
            trackId: 't1',
            date: '2026-06-01',
            kind: 'event',
            label: { pt: 'Sig 2', en: 'Sig 2' },
            predicted: true,
            source: null
        }
    ],
    intervals: [
        {
            id: 'ppp1-i1',
            projectId: 'ppp1',
            statusTypeId: 's1',
            startMilestoneId: 'ppp1-m1',
            endMilestoneId: 'ppp1-m3',
            containedMilestoneIds: ['ppp1-m2']
        },
        {
            id: 'ppp1-i2',
            projectId: 'ppp1',
            statusTypeId: 's2',
            startMilestoneId: 'ppp1-m3',
            endMilestoneId: 'ppp1-m4',
            containedMilestoneIds: []
        },
        {
            id: 'sig-i1',
            projectId: 'sig',
            trackId: 't1',
            statusTypeId: 's1',
            startMilestoneId: 'sig-m1',
            endMilestoneId: 'sig-m2',
            containedMilestoneIds: []
        }
    ]
});

describe('validateCanonicalData', () => {
    it('passes for live repository canonical JSON files', () => {
        const result = validateCanonicalData({
            site: projectsData.site,
            chapters: projectsData.chapters,
            projects: projectsData.projects,
            map: projectsData.map,
            statuses: statusesData.statuses,
            milestones: milestonesData.milestones,
            intervals: intervalsData.intervals
        });

        expect(result.success).toBe(true);
        expect(result.errors).toEqual([]);
    });

    it('supports shared boundary milestones across consecutive intervals', () => {
        const fixture = createValidFixture();
        expect(validateCanonicalData(fixture).success).toBe(true);
    });

    it('rejects duplicate IDs across chapters, projects, statuses, milestones, and intervals', () => {
        const fixture = createValidFixture();
        fixture.chapters.push(clone(fixture.chapters[0]));
        fixture.statuses.push(clone(fixture.statuses[0]));
        fixture.projects.push(clone(fixture.projects[0]));
        fixture.milestones.push(clone(fixture.milestones[0]));
        fixture.intervals.push(clone(fixture.intervals[0]));

        const result = validateCanonicalData(fixture);

        expect(result.success).toBe(false);
        expect(result.errors.some((e) => e.includes('chapter porto-lisboa') && e.includes('duplicate id'))).toBe(true);
        expect(result.errors.some((e) => e.includes('status s1') && e.includes('duplicate id'))).toBe(true);
        expect(result.errors.some((e) => e.includes('project ppp1') && e.includes('duplicate id'))).toBe(true);
        expect(result.errors.some((e) => e.includes('milestone ppp1-m1') && e.includes('duplicate id'))).toBe(true);
        expect(result.errors.some((e) => e.includes('interval ppp1-i1') && e.includes('duplicate id'))).toBe(true);
    });

    it('rejects unknown chapterId, statusOverrideId, projectId, and trackId references', () => {
        const fixture = createValidFixture();
        fixture.projects[0].chapterId = 'missing-chapter';
        fixture.projects[0].statusOverrideId = 's99';
        fixture.milestones[0].projectId = 'missing-project';
        fixture.milestones[4].trackId = 'missing-track';

        const result = validateCanonicalData(fixture);

        expect(result.success).toBe(false);
        expect(result.errors.some((e) => e.includes('project ppp1') && e.includes('chapterId'))).toBe(true);
        expect(result.errors.some((e) => e.includes('project ppp1') && e.includes('statusOverrideId'))).toBe(true);
        expect(result.errors.some((e) => e.includes('milestone ppp1-m1') && e.includes('projectId'))).toBe(true);
        expect(result.errors.some((e) => e.includes('milestone sig-m1') && e.includes('trackId'))).toBe(true);
    });

    it('rejects invalid calendar ISO dates and malformed date strings', () => {
        const fixture = createValidFixture();
        fixture.milestones[0].date = '2025-02-30';
        fixture.milestones[2].date = '2025-1-1';

        const result = validateCanonicalData(fixture);

        expect(result.success).toBe(false);
        expect(result.errors.some((e) => e.includes('milestone ppp1-m1') && e.includes('date'))).toBe(true);
        expect(result.errors.some((e) => e.includes('milestone ppp1-m3') && e.includes('date'))).toBe(true);
    });

    it('rejects out-of-order milestones within a project or track', () => {
        const fixture = createValidFixture();
        fixture.milestones[0].date = '2026-08-01';
        fixture.milestones[1].date = '2025-05-01';

        const result = validateCanonicalData(fixture);

        expect(result.success).toBe(false);
        expect(result.errors.some((e) => e.includes('project ppp1') && e.includes('chronological order'))).toBe(true);
    });

    it('requires an absolute HTTP(S) URL for confirmed milestones', () => {
        for (const badSource of [null, '', '#', 'ftp://example.com/file']) {
            const fixture = createValidFixture();
            fixture.milestones[0].predicted = false;
            fixture.milestones[0].source = badSource;

            const result = validateCanonicalData(fixture);

            expect(result.success).toBe(false);
            expect(result.errors.some((e) => e.includes('milestone ppp1-m1') && e.includes('source'))).toBe(true);
        }
    });

    it('allows null or HTTP(S) URLs for predicted milestones and rejects # or malformed URLs', () => {
        const validNull = createValidFixture();
        validNull.milestones[2].predicted = true;
        validNull.milestones[2].source = null;
        expect(validateCanonicalData(validNull).success).toBe(true);

        const validUrl = createValidFixture();
        validUrl.milestones[2].predicted = true;
        validUrl.milestones[2].source = 'https://example.com/forecast';
        expect(validateCanonicalData(validUrl).success).toBe(true);

        for (const badSource of ['#', '', 'not-a-url']) {
            const invalid = createValidFixture();
            invalid.milestones[2].predicted = true;
            invalid.milestones[2].source = badSource;

            const result = validateCanonicalData(invalid);

            expect(result.success).toBe(false);
            expect(result.errors.some((e) => e.includes('milestone ppp1-m3') && e.includes('source'))).toBe(true);
        }
    });

    it('rejects missing or blank pt/en localized labels', () => {
        const fixture = createValidFixture();
        fixture.statuses[0].label.en = '';
        fixture.milestones[0].label.pt = '   ';

        const result = validateCanonicalData(fixture);

        expect(result.success).toBe(false);
        expect(result.errors.some((e) => e.includes('status s1') && e.includes('label.en'))).toBe(true);
        expect(result.errors.some((e) => e.includes('milestone ppp1-m1') && e.includes('label.pt'))).toBe(true);
    });

    it('validates interval track requirements, project/track matching, ordering, and contained milestones', () => {
        const missingTrack = createValidFixture();
        delete missingTrack.intervals[2].trackId;
        expect(validateCanonicalData(missingTrack).errors.some((e) => e.includes('interval sig-i1') && e.includes('trackId'))).toBe(true);

        const crossProject = createValidFixture();
        crossProject.intervals[0].endMilestoneId = 'sig-m2';
        expect(validateCanonicalData(crossProject).errors.some((e) => e.includes('interval ppp1-i1') && e.includes('endMilestoneId'))).toBe(true);

        const reversedInterval = createValidFixture();
        reversedInterval.intervals[0].startMilestoneId = 'ppp1-m3';
        reversedInterval.intervals[0].endMilestoneId = 'ppp1-m1';
        expect(validateCanonicalData(reversedInterval).errors.some((e) => e.includes('interval ppp1-i1') && e.includes('precede'))).toBe(true);

        const duplicateBoundary = createValidFixture();
        duplicateBoundary.intervals[0].containedMilestoneIds = ['ppp1-m1'];
        expect(validateCanonicalData(duplicateBoundary).errors.some((e) => e.includes('interval ppp1-i1') && e.includes('duplicate boundary'))).toBe(true);

        const outsideContained = createValidFixture();
        outsideContained.intervals[0].containedMilestoneIds = ['ppp1-m4'];
        expect(validateCanonicalData(outsideContained).errors.some((e) => e.includes('interval ppp1-i1') && e.includes('falls outside'))).toBe(true);
    });

    it('validates map routes, signals, and stations against canonical projects', () => {
        const missingRoute = createValidFixture();
        missingRoute.map.routes = [];
        expect(validateCanonicalData(missingRoute).errors.some((e) => e.includes('project ppp1') && e.includes('map.route'))).toBe(true);

        const orphanSignal = createValidFixture();
        orphanSignal.map.signals.push({ projectId: 'ghost', x: 1, y: 2 });
        expect(validateCanonicalData(orphanSignal).errors.some((e) => e.includes('signal ghost'))).toBe(true);

        const orphanStation = createValidFixture();
        orphanStation.map.stations[0].projectIds.push('ghost');
        expect(validateCanonicalData(orphanStation).errors.some((e) => e.includes('station st1'))).toBe(true);
    });

    it('validates signalingCoverage projectIds and map signal overlayPathD', () => {
        const valid = createValidFixture();
        valid.projects[1].signalingCoverage = {
            projectIds: ['ppp1'],
            conventionalScope: { pt: 'Linha do Norte', en: 'Northern Line' }
        };
        valid.map.signals[0].overlayPathD = 'M 0,0 L 10,10';
        expect(validateCanonicalData(valid).success).toBe(true);

        const selfRef = createValidFixture();
        selfRef.projects[1].signalingCoverage = { projectIds: ['sig'] };
        expect(validateCanonicalData(selfRef).errors.some((e) => e.includes('cannot reference itself'))).toBe(true);

        const duplicateRef = createValidFixture();
        duplicateRef.projects[1].signalingCoverage = { projectIds: ['ppp1', 'ppp1'] };
        expect(validateCanonicalData(duplicateRef).errors.some((e) => e.includes('duplicate covered projectId'))).toBe(true);

        const unknownRef = createValidFixture();
        unknownRef.projects[1].signalingCoverage = { projectIds: ['missing-project'] };
        expect(validateCanonicalData(unknownRef).errors.some((e) => e.includes('unknown projectId missing-project'))).toBe(true);
    });

    it('validates rollingStock unitStatuses bounds and uniqueness', () => {
        const valid = createValidFixture();
        valid.projects[0].rollingStock = {
            baseUnits: 12,
            optionUnits: 8,
            carsPerUnit: 10,
            unitLengthLabel: { pt: '~ 200 m', en: '~ 200 m' },
            unitStatuses: [
                { tier: 'base', unitNumber: 1, status: 'testing', note: { pt: 'Teste', en: 'Test' } },
                { tier: 'option', unitNumber: 2, status: 'delivered' }
            ]
        };
        expect(validateCanonicalData(valid).success).toBe(true);

        const outOfRange = clone(valid);
        outOfRange.projects[0].rollingStock.unitStatuses[0].unitNumber = 13;
        expect(validateCanonicalData(outOfRange).errors.some((e) => e.includes('exceeds baseUnits'))).toBe(true);

        const duplicateUnit = clone(valid);
        duplicateUnit.projects[0].rollingStock.unitStatuses.push({ tier: 'base', unitNumber: 1, status: 'delivered' });
        expect(validateCanonicalData(duplicateUnit).errors.some((e) => e.includes('duplicate rolling stock unit entry'))).toBe(true);
    });
});
