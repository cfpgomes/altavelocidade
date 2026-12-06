import { describe, expect, it } from 'vitest';
import {
    createTimelineScale,
    dateToPercent,
    getAxisYears,
    getTodayPercent
} from './timelineScale.js';

describe('timelineScale', () => {
    const chartRange = { start: '2021-01-01', end: '2035-01-01' };

    it('maps domain boundaries to 0 and 100 and clamps out-of-range dates', () => {
        const scale = createTimelineScale(chartRange);

        expect(dateToPercent(scale, '2021-01-01')).toBeCloseTo(0, 5);
        expect(dateToPercent(scale, '2035-01-01')).toBeCloseTo(100, 5);
        expect(dateToPercent(scale, '2028-01-01')).toBeCloseTo(50, 0);
        expect(dateToPercent(scale, '2018-01-01')).toBe(0);
        expect(dateToPercent(scale, '2040-01-01')).toBe(100);
    });

    it('computes clamped today percentage and monotonic axis ticks', () => {
        const scale = createTimelineScale(chartRange);
        const todayPct = getTodayPercent(scale, new Date('2026-06-15T00:00:00'));
        expect(todayPct).toBeGreaterThan(0);
        expect(todayPct).toBeLessThan(100);

        const ticks = getAxisYears(chartRange, 2);
        expect(ticks[0].year).toBe(2021);
        expect(ticks[ticks.length - 1].year).toBe(2035);
        for (let i = 1; i < ticks.length; i += 1) {
            expect(ticks[i].pct).toBeGreaterThan(ticks[i - 1].pct);
        }
    });
});
