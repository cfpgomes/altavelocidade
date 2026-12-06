import { useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ChevronLeft, ExternalLink } from 'lucide-react';
import { getNormalizedProject } from '../data/normalize';
import Train from './Train';

const TimelineDetail = ({ lang }) => {
    const { sectionId } = useParams();
    const navigate = useNavigate();

    const section = getNormalizedProject(sectionId, lang);

    const trackLabelById = useMemo(() => {
        if (!section?.hasExplicitTracks) return {};
        return Object.fromEntries(section.tracks.map((track) => [track.id, track.label]));
    }, [section]);

    useEffect(() => {
        window.scrollTo(0, 0);
    }, [sectionId]);

    if (!section) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100 px-6">
                <div className="text-center">
                    <h1 className="text-4xl font-black text-slate-900 mb-2">404</h1>
                    <p className="text-lg text-slate-600 mb-6">{lang === 'pt' ? 'Seção não encontrada' : 'Section not found'}</p>
                    <button
                        onClick={() => navigate('/')}
                        className="bg-slate-900 hover:bg-slate-800 text-white px-6 py-2 rounded-lg font-semibold transition-all"
                    >
                        {lang === 'pt' ? 'Voltar ao Início' : 'Back to Home'}
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="flex flex-col min-h-screen bg-gradient-to-br from-slate-50 via-white to-slate-100 overflow-x-hidden">
            {/* Header */}
            <div className="sticky top-0 z-50 bg-white shadow-sm border-b border-slate-200">
                <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 sm:gap-4 flex-1 min-w-0">
                        <button
                            onClick={() => navigate(`/#${sectionId}`)}
                            className="p-2 hover:bg-slate-100 rounded-lg transition-colors flex items-center justify-center shrink-0"
                            title={lang === 'pt' ? 'Voltar' : 'Back'}
                        >
                            <ChevronLeft size={20} />
                        </button>
                        <div className="min-w-0">
                            <h1 className="text-xl sm:text-2xl font-black text-slate-900 truncate">{section.title}</h1>
                            <p className="text-xs sm:text-sm text-slate-500">
                                {lang === 'pt' ? 'Cronograma detalhado' : 'Detailed Timeline'}
                            </p>
                        </div>
                    </div>
                    <div className={`hidden sm:inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide border shrink-0 ${section.status.ui}`}>
                        <span className="w-2 h-2 rounded-full bg-current" />
                        {section.status.label}
                    </div>
                </div>
            </div>

            {/* Timeline Content - Flex Row */}
            <div className="flex-1 flex w-full justify-center">
                {/* Track Container */}
                <div className="relative w-12 sm:w-16 flex-shrink-0 overflow-hidden">
                    <div
                        className="absolute left-3 sm:left-5 top-0 bottom-0 pointer-events-none z-0"
                        style={{
                            width: '28px',
                            backgroundImage: `repeating-linear-gradient(
                                to bottom,
                                transparent 0px,
                                transparent 28px,
                                #94a3b8 28px,
                                #94a3b8 34px
                            )`,
                            backgroundSize: '100% 34px'
                        }}
                    />

                    <div className="absolute left-4 sm:left-6 top-0 bottom-0 w-1 bg-slate-800 z-10" />
                    <div className="absolute left-8 sm:left-10 top-0 bottom-0 w-1 bg-slate-800 z-10" />

                    <div
                        className="absolute left-3 sm:left-5 top-0 bottom-0 pointer-events-none z-20"
                        style={{
                            width: '28px',
                            backgroundImage: `linear-gradient(
                                to bottom,
                                rgba(255, 255, 255, 0.8) 0%,
                                rgba(255, 255, 255, 0.4) 30%,
                                rgba(255, 255, 255, 0) 60%,
                                rgba(0, 0, 0, 0) 100%
                            )`
                        }}
                    />

                    <Train />
                </div>

                {/* Content Container */}
                <div className="flex-1 min-w-0 max-w-3xl px-3 sm:px-6 overflow-y-auto">
                    {section.details?.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-6 sm:pt-8">
                            {section.details.map((detail, detailIdx) => (
                                <div key={detailIdx} className="bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
                                    <div className="text-[10px] uppercase text-slate-400 font-bold mb-1 break-words">{detail.label}</div>
                                    <div className="text-sm font-semibold text-slate-800 break-words">{detail.value}</div>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Timeline Items */}
                    <div className="space-y-4 sm:space-y-6 py-8 sm:py-10">
                        {section.milestones && section.milestones.length > 0 ? (
                            section.milestones.map((event) => {
                                const trackLabel = event.trackId ? trackLabelById[event.trackId] : null;
                                const cardClasses = `block p-4 sm:p-6 rounded-lg border-2 transition-all duration-200 ${
                                    event.predicted
                                        ? 'opacity-60 border-dashed bg-slate-50/70 border-slate-200'
                                        : 'bg-white border-slate-200'
                                } ${
                                    event.source
                                        ? 'hover:border-slate-900 hover:shadow-lg hover:-translate-y-0.5 cursor-pointer group'
                                        : 'cursor-default'
                                }`;

                                const inner = (
                                    <div className="flex items-start justify-between gap-3 sm:gap-4">
                                        <div className="flex-1 min-w-0">
                                            <div className="flex flex-wrap items-center gap-2 mb-2">
                                                <span className="text-xs sm:text-sm font-bold text-slate-500 uppercase tracking-wide">
                                                    {event.dateLabel}
                                                </span>
                                                {trackLabel && (
                                                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                                                        {trackLabel}
                                                    </span>
                                                )}
                                                {event.predicted && (
                                                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                                                        {lang === 'pt' ? 'Previsão' : 'Forecast'}
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-base sm:text-lg font-semibold text-slate-900 break-words">
                                                {event.label}
                                            </p>
                                        </div>
                                        {event.source && (
                                            <div className="text-slate-400 group-hover:text-slate-900 transition-colors shrink-0 mt-0.5">
                                                <ExternalLink size={18} />
                                            </div>
                                        )}
                                    </div>
                                );

                                return (
                                    <div key={event.id} className="relative">
                                        {event.source ? (
                                            <a
                                                href={event.source}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className={cardClasses}
                                            >
                                                {inner}
                                            </a>
                                        ) : (
                                            <div className={cardClasses}>
                                                {inner}
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        ) : (
                            <div className="text-center py-12">
                                <p className="text-slate-500">{lang === 'pt' ? 'Nenhum evento no cronograma' : 'No timeline events'}</p>
                            </div>
                        )}
                    </div>

                    {/* Back Button */}
                    <div className="flex justify-end py-8">
                        <button
                            onClick={() => navigate(`/#${sectionId}`)}
                            className="px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg transition-all duration-200"
                        >
                            {lang === 'pt' ? '← Voltar ao Início' : '← Back to Home'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default TimelineDetail;
