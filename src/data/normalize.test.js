import { describe, expect, it } from 'vitest';
import {
    CHART_END,
    CHART_START,
    getChapters,
    getMapMetadata,
    getMilestoneById,
    getNormalizedContent,
    getNormalizedProject,
    getRouteByProjectId,
    getStatusById,
    getStatuses
} from './normalize.js';

describe('normalized UI data layer', () => {
    it('loads chart range, 5 ordered chapters, 8 statuses, and 15 projects in PT and EN', () => {
        expect(CHART_START).toBe(2021);
        expect(CHART_END).toBe(2035);

        const ptContent = getNormalizedContent('pt');
        const enContent = getNormalizedContent('en');

        expect(ptContent.chapters.map((c) => c.id)).toEqual([
            'porto-lisboa',
            'lisboa-madrid',
            'porto-vigo',
            'sinalizacao',
            'comboios-portugal'
        ]);
        expect(ptContent.projects).toHaveLength(15);
        expect(enContent.projects).toHaveLength(15);
        expect(getStatuses('pt').map((s) => s.id)).toEqual(['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8']);
        expect(getStatusById('s7', 'pt')?.label).toBe('Ensaios e Certificação');
        expect(getStatusById('s7', 'en')?.label).toBe('Testing & Certification');
        expect(getChapters('en')[0].title).toBe('LAV Porto - Lisbon');
    });

    it('derives current project statuses automatically from intervals and overrides', () => {
        const expected = {
            ppp1: 's6',
            ppp2: 's4',
            ppp3: 's2',
            'quadruplicacao-linha-norte': 's2',
            'quadruplicacao-castanheira-azambuja': 's2',
            'lav-lisboa-madrid-terceira-travessia': 's1',
            'lav-lisboa-madrid-barreiro-evora': 's1',
            'lav-lisboa-madrid-evora-elvas': 's7',
            'lav-lisboa-madrid-duplicacao-evora-elvas': 's1',
            'lav-lisboa-madrid-ligacao-transfonteiriça': 's1',
            'lav-porto-vigo-fase-1': 's2',
            'lav-porto-vigo-fase-2': 's2',
            'sinalizacao-st01': 's3',
            'sinalizacao-evora-elvas': 's7',
            comboios: 's3'
        };

        for (const [projectId, statusId] of Object.entries(expected)) {
            expect(getNormalizedProject(projectId, 'pt')?.statusId).toBe(statusId);
        }
    });

    it('reconciles PPP1 shared s4->s5 boundary, 6 contained RECAPE milestones, and s7/s8 phases', () => {
        const ppp1 = getNormalizedProject('ppp1', 'en');
        expect(ppp1).not.toBeNull();

        const evalAward = ppp1.intervals.find((i) => i.id === 'ppp1-s4');
        const licensing = ppp1.intervals.find((i) => i.id === 'ppp1-s5');
        expect(evalAward?.endMilestoneId).toBe(licensing?.startMilestoneId);
        expect(licensing?.containedMilestones).toHaveLength(6);
        expect(licensing?.opacityMode).toBe('confirmed');

        const construction = ppp1.intervals.find((i) => i.id === 'ppp1-s6');
        expect(construction?.opacityMode).toBe('half-predicted');
        expect(construction?.containedMilestones.map((m) => m.id)).toContain('ppp1-milestone-12');

        const testing = ppp1.intervals.find((i) => i.id === 'ppp1-s7');
        const service = ppp1.intervals.find((i) => i.id === 'ppp1-s8');
        expect(testing?.endMilestoneId).toBe(service?.startMilestoneId);
    });

    it('derives corridor signalingReadiness checks and signalingCoverage metadata cleanly', () => {
        const chapters = getChapters('pt');
        const portoLisboa = chapters.find((c) => c.id === 'porto-lisboa');
        const lisboaMadrid = chapters.find((c) => c.id === 'lisboa-madrid');
        const portoVigo = chapters.find((c) => c.id === 'porto-vigo');
        const sinalizacao = chapters.find((c) => c.id === 'sinalizacao');
        const comboiosChapter = chapters.find((c) => c.id === 'comboios-portugal');

        expect(portoLisboa?.signalingReadiness?.coveredCount).toBe(1);
        expect(portoLisboa?.signalingReadiness?.totalCount).toBe(5);
        expect(portoLisboa?.signalingReadiness?.items.find((i) => i.projectId === 'ppp1')?.contracts[0].id).toBe('sinalizacao-st01');
        expect(portoLisboa?.signalingReadiness?.items.find((i) => i.projectId === 'ppp2')?.covered).toBe(false);

        expect(lisboaMadrid?.signalingReadiness?.coveredCount).toBe(1);
        expect(lisboaMadrid?.signalingReadiness?.totalCount).toBe(5);
        expect(
            lisboaMadrid?.signalingReadiness?.items.find((i) => i.projectId === 'lav-lisboa-madrid-evora-elvas')?.contracts[0].id
        ).toBe('sinalizacao-evora-elvas');

        expect(portoVigo?.signalingReadiness?.coveredCount).toBe(0);
        expect(portoVigo?.signalingReadiness?.totalCount).toBe(2);

        expect(sinalizacao?.signalingReadiness).toBeNull();
        expect(comboiosChapter?.signalingReadiness).toBeNull();

        const st01 = getNormalizedProject('sinalizacao-st01', 'pt');
        expect(st01?.signalingCoverage?.coveredProjects.map((p) => p.id)).toEqual(['ppp1']);
        expect(st01?.signalingCoverage?.conventionalScope).toContain('Entroncamento');

        expect(getStatusById('s6', 'en')?.label).toBe('Construction');
        expect(getMilestoneById('ppp1-milestone-11', 'en')?.date).toBe('2026-09-01');
        expect(getRouteByProjectId('ppp1')?.projectId).toBe('ppp1');
        expect(getMapMetadata('pt').routes).toHaveLength(11);
        expect(getMapMetadata('pt').signals.map((s) => s.projectId)).toEqual(['sinalizacao-st01', 'sinalizacao-evora-elvas']);

        const comboios = getNormalizedProject('comboios', 'pt');
        expect(comboios?.rollingStock?.baseUnitList).toHaveLength(12);
        expect(comboios?.rollingStock?.optionUnitList).toHaveLength(8);
        expect(comboios?.rollingStock?.baseUnitList.every((u) => u.status === 'not_started')).toBe(true);
        expect(comboios?.rollingStock?.optionUnitList.every((u) => u.status === 'not_started')).toBe(true);

        const alverca = getNormalizedProject('quadruplicacao-linha-norte', 'pt');
        const castanheira = getNormalizedProject('quadruplicacao-castanheira-azambuja', 'pt');
        const evoraElvas = getNormalizedProject('lav-lisboa-madrid-evora-elvas', 'pt');
        const sigEvoraElvas = getNormalizedProject('sinalizacao-evora-elvas', 'pt');
        expect(alverca?.intervals.find((i) => i.id === 'quadruplicacao-linha-norte-s1')?.opacityMode).toBe('confirmed');
        expect(castanheira?.intervals.find((i) => i.id === 'quadruplicacao-castanheira-azambuja-s1')?.opacityMode).toBe('confirmed');
        expect(evoraElvas?.intervals.find((i) => i.id === 'lav-lisboa-madrid-evora-elvas-s6')?.opacityMode).toBe('confirmed');
        expect(sigEvoraElvas?.intervals.find((i) => i.id === 'sinalizacao-evora-elvas-s6')?.opacityMode).toBe('confirmed');
    });

    it('switches labels by language without mutating IDs, dates, status identity, or sources', () => {
        const ptPpp2 = getNormalizedProject('ppp2', 'pt');
        const enPpp2 = getNormalizedProject('ppp2', 'en');

        expect(ptPpp2?.statusId).toBe(enPpp2?.statusId);
        expect(ptPpp2?.milestones.map((m) => m.id)).toEqual(enPpp2?.milestones.map((m) => m.id));
        expect(ptPpp2?.milestones.map((m) => m.date)).toEqual(enPpp2?.milestones.map((m) => m.date));
        expect(ptPpp2?.milestones.map((m) => m.predicted)).toEqual(enPpp2?.milestones.map((m) => m.predicted));
        expect(ptPpp2?.milestones.map((m) => m.source)).toEqual(enPpp2?.milestones.map((m) => m.source));
        expect(ptPpp2?.milestones[0].label).not.toBe(enPpp2?.milestones[0].label);
    });
});
