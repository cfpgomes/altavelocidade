import { ArrowUpRight, Radio } from 'lucide-react';

const CorridorSignalingReadiness = ({ readiness, lang = 'pt', onSelectProject }) => {
    if (!readiness || !readiness.items?.length) return null;

    const isPT = lang === 'pt';
    const title = isPT ? 'Prontidão de Sinalização e ETCS' : 'Signaling & ETCS Readiness';
    const subtitle = isPT
        ? 'A sinalização (ETCS / GSM-R / CONVEL) é contratada em separado pela Infraestruturas de Portugal e cruza troços de alta velocidade com a rede convencional.'
        : 'Signaling (ETCS / GSM-R / CONVEL) is procured separately by Infraestruturas de Portugal across both high-speed sections and conventional lines.';
    const countLabel = isPT
        ? `${readiness.coveredCount} / ${readiness.totalCount} troços cobertos`
        : `${readiness.coveredCount} / ${readiness.totalCount} sections covered`;
    const uncoveredLabel = isPT ? 'Sem concurso lançado' : 'No tender launched';

    return (
        <div className="px-4 sm:px-6 md:px-12 py-8 bg-slate-50/70 border-t border-slate-200">
            <div className="max-w-2xl">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 text-slate-900">
                        <Radio size={18} className="text-slate-600 shrink-0" />
                        <h3 className="text-lg font-extrabold tracking-tight">{title}</h3>
                    </div>
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-white text-slate-700 border border-slate-200 shadow-sm">
                        {countLabel}
                    </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-500 leading-relaxed mb-4">
                    {subtitle}
                </p>

                <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden shadow-sm">
                    {readiness.items.map((item) => (
                        <div
                            key={item.projectId}
                            className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                        >
                            <button
                                type="button"
                                onClick={() => onSelectProject?.(item.projectId)}
                                className="text-left text-sm font-semibold text-slate-800 hover:text-slate-950 hover:underline transition-colors cursor-pointer"
                            >
                                {item.projectTitle}
                            </button>

                            {item.covered ? (
                                <div className="flex flex-wrap items-center gap-2">
                                    {item.contracts.map((contract) => (
                                        <button
                                            key={contract.id}
                                            type="button"
                                            onClick={() => onSelectProject?.(contract.id)}
                                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border transition-all hover:brightness-95 cursor-pointer ${contract.status.ui}`}
                                            title={contract.title}
                                        >
                                            <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />
                                            <span className="truncate max-w-[200px]">{contract.title}</span>
                                            <span className="opacity-75">• {contract.status.label}</span>
                                            <ArrowUpRight size={12} className="shrink-0" />
                                        </button>
                                    ))}
                                </div>
                            ) : (
                                <span className="inline-flex items-center self-start sm:self-auto px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-500 border border-slate-200">
                                    {uncoveredLabel}
                                </span>
                            )}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default CorridorSignalingReadiness;
