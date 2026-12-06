import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMediaQuery } from 'usehooks-ts';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import TodayLine from './TodayLine';
import TimelineTrack from './TimelineTrack';
import { createTimelineScale, getAxisYears, getTodayPercent } from '../utils/timelineScale';

const Section = ({ project, texts, chartRange, isFirst, isLast, idx, onSelectProject }) => {
    const navigate = useNavigate();
    const isMobile = useMediaQuery('(max-width: 767px)');

    const scale = useMemo(() => createTimelineScale(chartRange), [chartRange]);
    const todayPercent = getTodayPercent(scale);
    const axisYears = useMemo(() => getAxisYears(chartRange, 2), [chartRange]);

    const paddingClasses = `${isFirst ? 'pt-8' : 'pt-8'} ${isLast ? 'pb-8' : 'pb-8'}`;

    return (
        <div
            id={project.id}
            className={`flex flex-col ${paddingClasses} ${isFirst ? '-mt-px' : ''} px-4 sm:px-6 md:px-12 border-b border-slate-100 snap-start bg-white section-animate`}
            style={{ animationDelay: `${idx * 0.1}s` }}
        >
            <div className="mb-6">
                <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide mb-3 border break-words ${project.status.ui}`}>
                    <div className="w-2 h-2 rounded-full bg-current" />
                    {project.status.label}
                </div>
                <h2 className="text-2xl sm:text-3xl md:text-4xl font-black text-slate-900 mb-4">{project.title}</h2>
                <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">{project.description}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mb-6 max-w-2xl">
                {project.details.map((detail, detailIdx) => (
                    <div key={detailIdx} className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                        <div className="text-[10px] uppercase text-slate-400 font-bold mb-1 break-words">{detail.label}</div>
                        <div className="text-sm font-semibold text-slate-800 break-words">{detail.value}</div>
                    </div>
                ))}
            </div>

            {project.signalingCoverage && (
                <div className="mb-8 max-w-2xl bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        {texts.lang === 'pt' ? 'Troços abrangidos no tracker' : 'Covered sections in tracker'}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {project.signalingCoverage.coveredProjects.map((target) => (
                            <button
                                key={target.id}
                                type="button"
                                onClick={() => onSelectProject?.(target.id)}
                                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-white text-slate-800 border border-slate-200 hover:border-slate-400 shadow-sm transition-colors cursor-pointer"
                            >
                                <span>{target.title}</span>
                                <ArrowUpRight size={12} className="text-slate-500 shrink-0" />
                            </button>
                        ))}
                    </div>
                    {project.signalingCoverage.conventionalScope && (
                        <div className="text-xs text-slate-600 leading-relaxed pt-1 border-t border-slate-200/70">
                            <span className="font-semibold text-slate-700">
                                {texts.lang === 'pt' ? 'Rede convencional associada: ' : 'Associated conventional network: '}
                            </span>
                            {project.signalingCoverage.conventionalScope}
                        </div>
                    )}
                </div>
            )}

            <div className="bg-slate-50 p-4 sm:p-6 rounded-xl border border-slate-200 shadow-inner relative">
                {!isMobile ? (
                    <>
                        <div className="relative w-full h-6 text-[10px] text-slate-400 font-mono mb-4 border-b border-slate-200">
                            {axisYears.map(({ year, pct }) => {
                                let translate = '-translate-x-1/2';
                                if (pct === 0) translate = 'translate-x-0';
                                if (pct >= 100) translate = '-translate-x-full';

                                return (
                                    <span
                                        key={year}
                                        className={`absolute bottom-2 ${translate}`}
                                        style={{ left: `${pct}%` }}
                                    >
                                        {year}
                                    </span>
                                );
                            })}
                        </div>

                        <div className="space-y-4 relative z-0">
                            <TodayLine percent={todayPercent} label={texts.gantt.today} orientation="horizontal" />

                            <div className="space-y-3">
                                <div className="text-xs font-medium text-slate-500">{texts.gantt.actual}</div>
                                {project.tracks.map((track) => (
                                    <div key={track.id}>
                                        {project.hasExplicitTracks && track.label && (
                                            <div className="text-[11px] font-semibold text-slate-600 mb-1">
                                                {track.label}
                                            </div>
                                        )}
                                        <TimelineTrack
                                            intervals={track.intervals}
                                            milestones={track.milestones}
                                            plannedSchedule={project.plannedSchedule}
                                            plannedLabel={texts.gantt.initial}
                                            scale={scale}
                                            orientation="horizontal"
                                            lang={texts.lang}
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>
                    </>
                ) : (
                    <div className="space-y-4">
                        <div className="space-y-1">
                            <div className="text-xs font-medium text-slate-500">{texts.gantt.actual}</div>
                            <p className="text-[11px] text-slate-400">
                                {texts.lang === 'pt'
                                    ? 'Toque numa fase ou marco para detalhes; toque novamente para abrir a fonte.'
                                    : 'Tap a phase or milestone for details; tap again to open source.'}
                            </p>
                        </div>

                        <div className="space-y-6">
                            {project.tracks.map((track) => (
                                <div key={track.id}>
                                    {project.hasExplicitTracks && track.label && (
                                        <div className="text-xs font-semibold text-slate-600 mb-2">
                                            {track.label}
                                        </div>
                                    )}
                                    <div className="relative flex gap-3 h-[480px]">
                                        <div className="relative w-10 h-full text-[10px] text-slate-400 font-mono border-r border-slate-200 shrink-0">
                                            {axisYears.map(({ year, pct }) => {
                                                let translate = '-translate-y-1/2';
                                                if (pct === 0) translate = 'translate-y-0';
                                                if (pct >= 100) translate = '-translate-y-full';

                                                return (
                                                    <span
                                                        key={year}
                                                        className={`absolute right-2 ${translate}`}
                                                        style={{ top: `${pct}%` }}
                                                    >
                                                        {year}
                                                    </span>
                                                );
                                            })}
                                        </div>
                                        <div className="relative flex-1 h-full">
                                            {axisYears.map(({ year, pct }) => (
                                                <div
                                                    key={`guide-${year}`}
                                                    className="absolute left-0 right-0 border-t border-slate-200/70 pointer-events-none"
                                                    style={{ top: `${pct}%` }}
                                                />
                                            ))}
                                            <TodayLine percent={todayPercent} label={texts.gantt.today} orientation="vertical" />
                                            <TimelineTrack
                                                intervals={track.intervals}
                                                milestones={track.milestones}
                                                plannedSchedule={project.plannedSchedule}
                                                plannedLabel={texts.gantt.initial}
                                                scale={scale}
                                                orientation="vertical"
                                                lang={texts.lang}
                                            />
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                <div className="mt-4 flex items-center gap-2 text-[11px] text-slate-500">
                    <span className="inline-block w-5 h-1.5 rounded-full bg-slate-400/80 shrink-0" />
                    <span>{texts.gantt.initial}</span>
                </div>

                <div className="flex justify-end">
                    <button
                        onClick={() => navigate(`/${project.id}`)}
                        className="mt-5 px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 flex items-center gap-2"
                    >
                        <span>{texts.lang === 'pt' ? 'Mais detalhes' : 'More details'}</span>
                        <ChevronRight size={16} />
                    </button>
                </div>
            </div>
        </div>
    );
};

export default Section;
