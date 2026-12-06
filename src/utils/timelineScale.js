import { scaleTime } from 'd3-scale';
import { getYear, parseISO } from 'date-fns';

export const createTimelineScale = (chartRange) => (
    scaleTime()
        .domain([parseISO(chartRange.start), parseISO(chartRange.end)])
        .range([0, 100])
        .clamp(true)
);

export const dateToPercent = (scale, isoDate) => scale(parseISO(isoDate));

export const getTodayPercent = (scale, now = new Date()) => scale(now);

export const getAxisYears = (chartRange, step = 1) => {
    const startYear = getYear(parseISO(chartRange.start));
    const endYear = getYear(parseISO(chartRange.end));
    const scale = createTimelineScale(chartRange);
    const years = [];

    for (let year = startYear; year <= endYear; year += step) {
        years.push({
            year,
            pct: scale(new Date(year, 0, 1))
        });
    }

    return years;
};
