import { ExternalLink } from 'lucide-react';
import FloatingTooltip from './FloatingTooltip';
import { dateToPercent } from '../utils/timelineScale';

const getIntervalStyle = (hex, opacityMode, orientation = 'horizontal') => {
    const gradientDir = orientation === 'vertical' ? 'to bottom' : 'to right';
    const fadedHex = `${hex}59`;

    if (opacityMode === 'confirmed') {
        return { backgroundColor: hex };
    }
    if (opacityMode === 'half-predicted') {
        return {
            background: `linear-gradient(${gradientDir}, ${hex} 0%, ${hex} 48%, ${fadedHex} 52%, ${fadedHex} 100%)`
        };
    }
    if (opacityMode === 'predicted-start-confirmed-end') {
        return {
            background: `linear-gradient(${gradientDir}, ${fadedHex} 0%, ${fadedHex} 48%, ${hex} 52%, ${hex} 100%)`
        };
    }
    return { backgroundColor: fadedHex };
};

const getIntervalSource = (interval) => {
    if (!interval.startMilestone?.predicted && interval.startMilestone?.source) {
        return interval.startMilestone.source;
    }
    if (!interval.endMilestone?.predicted && interval.endMilestone?.source) {
        return interval.endMilestone.source;
    }
    return null;
};

const deduplicateMilestones = (milestones = []) => {
    const seen = new Set();
    return milestones.filter((milestone) => {
        if (!milestone?.id || seen.has(milestone.id)) return false;
        seen.add(milestone.id);
        return true;
    });
};

const TimelineTrack = ({
    intervals = [],
    milestones = [],
    plannedSchedule = null,
    plannedLabel = '',
    scale,
    orientation = 'horizontal',
    lang = 'pt',
    showMilestones = true,
    compact = false
}) => {
    const isVertical = orientation === 'vertical';
    const forecastWord = lang === 'pt' ? 'Previsão' : 'Forecast';
    const milestoneItems = showMilestones ? deduplicateMilestones(milestones) : [];
    const boundaryMilestoneIds = new Set(
        intervals.flatMap((interval) => [interval.startMilestoneId, interval.endMilestoneId]).filter(Boolean)
    );

    const plannedStartPct = plannedSchedule ? dateToPercent(scale, plannedSchedule.start) : 0;
    const plannedEndPct = plannedSchedule ? dateToPercent(scale, plannedSchedule.end) : 0;
    const plannedSizePct = Math.max(0, plannedEndPct - plannedStartPct);

    const renderIntervals = () => intervals.map((interval) => {
        const startPct = dateToPercent(scale, interval.startDate);
        const endPct = dateToPercent(scale, interval.endDate);
        const sizePct = Math.max(0.6, endPct - startPct);
        const hex = interval.status?.hex || '#64748b';
        const barSource = getIntervalSource(interval);
        const visualStyle = getIntervalStyle(hex, interval.opacityMode, orientation);

        const positionStyle = isVertical
            ? { top: `${startPct}%`, height: `${sizePct}%`, left: 0, right: 0 }
            : { left: `${startPct}%`, width: `${sizePct}%`, top: 0, bottom: 0 };

        const tooltipContent = (
            <div className="space-y-1">
                <div className="font-semibold leading-snug">{interval.label}</div>
                <div className="text-[11px] text-slate-300">
                    {interval.startDateLabel} – {interval.endDateLabel}
                </div>
                {interval.status?.label && interval.status.label !== interval.label && (
                    <div className="text-[11px] text-slate-300">{interval.status.label}</div>
                )}
                {interval.opacityMode !== 'confirmed' && (
                    <div className="text-[10px] uppercase tracking-wider text-amber-300">
                        {interval.opacityMode === 'half-predicted'
                            ? (lang === 'pt' ? 'Em curso • fim previsto' : 'In progress • forecast end')
                            : forecastWord}
                    </div>
                )}
                {interval.containedMilestones?.length > 0 && (
                    <div className="text-[11px] text-slate-400">
                        {lang === 'pt'
                            ? `${interval.containedMilestones.length} marco(s) intermédio(s)`
                            : `${interval.containedMilestones.length} intermediate milestone(s)`}
                    </div>
                )}
                {isVertical && barSource && (
                    <div className="text-[10px] text-sky-300 pt-0.5">
                        {lang === 'pt' ? 'Toque novamente para abrir a fonte ↗' : 'Tap again to open source ↗'}
                    </div>
                )}
            </div>
        );

        const barClasses = `absolute transition-all duration-200 hover:brightness-110 hover:shadow-md hover:z-10 flex items-center justify-center ${
            isVertical ? 'border-b border-white/25 last:border-b-0' : 'border-r border-white/25 last:border-r-0'
        } ${barSource ? 'cursor-pointer' : 'cursor-default'}`;

        const innerIcon = barSource && sizePct > 2.2 ? (
            <ExternalLink size={compact ? 9 : 11} className="text-white drop-shadow-sm shrink-0" />
        ) : null;

        const element = barSource ? (
            <a
                href={barSource}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={interval.label}
                className={barClasses}
                style={{ ...positionStyle, ...visualStyle }}
            >
                {innerIcon}
            </a>
        ) : (
            <div
                tabIndex={0}
                aria-label={interval.label}
                className={barClasses}
                style={{ ...positionStyle, ...visualStyle }}
            />
        );

        return (
            <FloatingTooltip
                key={interval.id}
                content={tooltipContent}
                placement="right"
                followPointer={!isVertical}
            >
                {element}
            </FloatingTooltip>
        );
    });

    const renderMilestoneMarkers = () => milestoneItems.map((milestone) => {
        const pct = dateToPercent(scale, milestone.date);
        const isBoundary = boundaryMilestoneIds.has(milestone.id);
        const hitTargetPosStyle = isVertical
            ? { top: `${pct}%`, transform: 'translateY(-50%)' }
            : { left: `${pct}%`, transform: 'translateX(-50%)' };

        const hitTargetBounds = isBoundary
            ? (isVertical ? '-left-1 -right-1 h-4' : '-top-1 -bottom-1 w-3')
            : (isVertical ? 'left-0 right-0 h-4' : 'top-0 bottom-0 w-3');

        const hitTargetClasses = `group absolute z-20 flex items-center justify-center focus:outline-none ${hitTargetBounds} ${milestone.source ? 'cursor-pointer' : 'cursor-help'}`;

        let lineClasses;
        if (isBoundary) {
            lineClasses = milestone.predicted
                ? (isVertical
                    ? 'w-full h-0 border-t-2 border-dashed border-slate-700/60 opacity-60 transition-all duration-150 group-hover:opacity-100 group-hover:scale-x-105 group-hover:border-slate-900 group-focus-visible:opacity-100 group-focus-visible:border-slate-900'
                    : 'h-full w-0 border-l-2 border-dashed border-slate-700/60 opacity-60 transition-all duration-150 group-hover:opacity-100 group-hover:scale-y-110 group-hover:border-slate-900 group-focus-visible:opacity-100 group-focus-visible:border-slate-900')
                : (isVertical
                    ? 'w-full h-[2px] rounded-full bg-slate-900 ring-1 ring-white/90 shadow-sm transition-all duration-150 group-hover:h-[3px] group-hover:bg-slate-950 group-hover:scale-x-105 group-focus-visible:h-[3px] group-focus-visible:ring-2 group-focus-visible:ring-slate-900'
                    : 'h-full w-[2px] rounded-full bg-slate-900 ring-1 ring-white/90 shadow-sm transition-all duration-150 group-hover:w-[3px] group-hover:bg-slate-950 group-hover:scale-y-110 group-focus-visible:w-[3px] group-focus-visible:ring-2 group-focus-visible:ring-slate-900');
        } else {
            lineClasses = milestone.predicted
                ? (isVertical
                    ? 'w-[75%] h-0 border-t border-dashed border-slate-700/40 opacity-50 transition-all duration-150 group-hover:w-full group-hover:opacity-100 group-hover:border-slate-900 group-focus-visible:w-full group-focus-visible:opacity-100 group-focus-visible:border-slate-900'
                    : 'h-[75%] w-0 border-l border-dashed border-slate-700/40 opacity-50 transition-all duration-150 group-hover:h-full group-hover:opacity-100 group-hover:border-slate-900 group-focus-visible:h-full group-focus-visible:opacity-100 group-focus-visible:border-slate-900')
                : (isVertical
                    ? 'w-[75%] h-[1px] rounded-full bg-slate-900/45 ring-1 ring-white/35 transition-all duration-150 group-hover:w-full group-hover:h-[2px] group-hover:bg-slate-900 group-hover:ring-white/90 group-focus-visible:w-full group-focus-visible:h-[2px] group-focus-visible:bg-slate-900'
                    : 'h-[75%] w-[1px] rounded-full bg-slate-900/45 ring-1 ring-white/35 transition-all duration-150 group-hover:h-full group-hover:w-[2px] group-hover:bg-slate-900 group-hover:ring-white/90 group-focus-visible:h-full group-focus-visible:w-[2px] group-focus-visible:bg-slate-900');
        }

        const tooltipContent = (
            <div className="space-y-1">
                <div className="flex items-center gap-2 text-[11px] uppercase tracking-wide text-slate-300">
                    <span>{milestone.dateLabel}</span>
                    {milestone.predicted && (
                        <span className="text-amber-300 font-semibold">• {forecastWord}</span>
                    )}
                </div>
                <div className="font-semibold leading-snug">{milestone.label}</div>
                {isVertical && milestone.source && (
                    <div className="text-[10px] text-sky-300 pt-0.5">
                        {lang === 'pt' ? 'Toque novamente para abrir a fonte ↗' : 'Tap again to open source ↗'}
                    </div>
                )}
            </div>
        );

        const markerEl = milestone.source ? (
            <a
                href={milestone.source}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${milestone.dateLabel}: ${milestone.label}`}
                className={hitTargetClasses}
                style={hitTargetPosStyle}
            >
                <span className={lineClasses} />
            </a>
        ) : (
            <button
                type="button"
                aria-label={`${milestone.dateLabel}: ${milestone.label}`}
                className={hitTargetClasses}
                style={hitTargetPosStyle}
            >
                <span className={lineClasses} />
            </button>
        );

        return (
            <FloatingTooltip
                key={milestone.id}
                content={tooltipContent}
                placement="right"
                followPointer={!isVertical}
            >
                {markerEl}
            </FloatingTooltip>
        );
    });

    const renderPlannedLine = () => {
        if (!plannedSchedule) return null;

        const tooltipContent = (
            <div>
                {plannedLabel ? `${plannedLabel}: ` : ''}
                <span className="font-mono">
                    {plannedSchedule.startLabel} – {plannedSchedule.endLabel}
                </span>
            </div>
        );

        if (isVertical) {
            return (
                <div className="relative w-1.5 h-full bg-slate-100 rounded-full overflow-hidden shrink-0">
                    <FloatingTooltip content={tooltipContent} placement="right" followPointer={false} offsetPx={66}>
                        <div
                            tabIndex={0}
                            aria-label={plannedLabel || 'Planned schedule'}
                            className="absolute left-0 right-0 bg-slate-400/80 rounded-full"
                            style={{ top: `${plannedStartPct}%`, height: `${plannedSizePct}%` }}
                        />
                    </FloatingTooltip>
                </div>
            );
        }

        return (
            <div className="relative w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <FloatingTooltip content={tooltipContent} placement="right">
                    <div
                        tabIndex={0}
                        aria-label={plannedLabel || 'Planned schedule'}
                        className="absolute top-0 bottom-0 bg-slate-400/80 rounded-full"
                        style={{ left: `${plannedStartPct}%`, width: `${plannedSizePct}%` }}
                    />
                </FloatingTooltip>
            </div>
        );
    };

    if (isVertical) {
        return (
            <div className="flex items-stretch gap-2.5 h-full">
                {renderPlannedLine()}
                <div className="relative w-11 shrink-0 h-full bg-slate-100 rounded-md border border-slate-200 overflow-visible">
                    <div className="relative h-full w-full rounded-md overflow-hidden">
                        {renderIntervals()}
                    </div>
                    {renderMilestoneMarkers()}
                </div>
            </div>
        );
    }

    return (
        <div className="w-full space-y-1">
            <div className={`relative w-full ${compact ? 'h-7' : 'h-8'} bg-slate-100 rounded-md border border-slate-200 overflow-visible`}>
                <div className="relative h-full w-full rounded-md overflow-hidden">
                    {renderIntervals()}
                </div>
                {renderMilestoneMarkers()}
            </div>
            {renderPlannedLine()}
        </div>
    );
};

export default TimelineTrack;
