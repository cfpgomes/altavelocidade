import { useMemo } from 'react';
import TimelineTrack from './TimelineTrack';
import { createTimelineScale, getAxisYears, getTodayPercent } from '../utils/timelineScale';

const CompleteGanttChart = ({ chapters, chartRange, lang, todayLabel, plannedLabel }) => {
    const scale = useMemo(() => createTimelineScale(chartRange), [chartRange]);
    const todayPosition = getTodayPercent(scale);
    const axisYears = useMemo(() => getAxisYears(chartRange, 1), [chartRange]);
    const yearCount = Math.max(1, axisYears.length - 1);

    return (
        <div className="overflow-x-auto">
            <div className="inline-block min-w-full relative">
                {/* Today Line */}
                <div
                    className="absolute top-0 bottom-0 w-0.5 z-20 bg-red-500 pointer-events-none"
                    style={{ left: `calc(12rem + (100% - 12rem) * ${todayPosition / 100})` }}
                >
                    <div className="absolute top-8 left-0">
                        <span className="absolute -translate-x-1/2 text-xs font-mono font-medium text-white bg-red-500 px-1.5 py-0.5 rounded-md shadow-md whitespace-nowrap">
                            {todayLabel}
                        </span>
                    </div>
                </div>

                {/* Year Header */}
                <div className="flex gap-0 mb-4">
                    <div className="w-48 flex-shrink-0" />
                    <div className="flex-1 flex gap-0">
                        {axisYears.slice(0, -1).map(({ year }) => (
                            <div
                                key={year}
                                className="flex-1 text-center text-xs font-semibold text-slate-600 py-2 border-l border-slate-300"
                                style={{ minWidth: `${100 / yearCount}%` }}
                            >
                                {year}
                            </div>
                        ))}
                    </div>
                </div>

                {/* Gantt Rows with Chapter Separators */}
                <div className="space-y-6">
                    {chapters.map((chapter) => (
                        <div key={chapter.id}>
                            <div className="mb-3 pl-48">
                                <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wide">
                                    {chapter.title}
                                </h3>
                            </div>

                            <div className="space-y-3">
                                {chapter.projects.flatMap((project) => (
                                    project.tracks.map((track) => (
                                        <div key={`${project.id}-${track.id}`} className="flex items-start gap-0 group">
                                            <div className="w-48 flex-shrink-0 pr-4 pt-1">
                                                <p className="text-xs font-medium text-slate-600 truncate">
                                                    {project.hasExplicitTracks && track.label
                                                        ? `${project.title} — ${track.label}`
                                                        : project.title}
                                                </p>
                                            </div>
                                            <div className="flex-1">
                                                <TimelineTrack
                                                    intervals={track.intervals}
                                                    plannedSchedule={project.plannedSchedule}
                                                    plannedLabel={plannedLabel}
                                                    scale={scale}
                                                    orientation="horizontal"
                                                    lang={lang}
                                                    showMilestones={false}
                                                    compact
                                                />
                                            </div>
                                        </div>
                                    ))
                                ))}
                            </div>
                        </div>
                    ))}
                </div>

                <div className="mt-6 pl-48 flex items-center gap-2 text-xs text-slate-500">
                    <span className="inline-block w-5 h-1.5 rounded-full bg-slate-400/80 shrink-0" />
                    <span>{plannedLabel}</span>
                </div>
            </div>
        </div>
    );
};

export default CompleteGanttChart;
