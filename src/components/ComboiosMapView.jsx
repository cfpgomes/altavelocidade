import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useResizeObserver } from 'usehooks-ts';
import FloatingTooltip from './FloatingTooltip';
import frontcar from '../../frontcarexport.svg';
import middlecar from '../../middlecarexport.svg';

const UNIT_STATUS_META = {
    not_started: {
        label: { pt: 'Não iniciado', en: 'Not started' },
        optionLabel: { pt: 'Opção não exercida', en: 'Option not exercised' },
        baseClass: 'bg-white border-slate-400',
        optionClass: 'bg-white/70 border-dashed border-slate-400',
        swatchClass: 'bg-white border-slate-400'
    },
    manufacturing: {
        label: { pt: 'Em fabrico', en: 'Manufacturing' },
        baseClass: 'bg-[#eab308] border-[#ca8a04]',
        optionClass: 'bg-[#eab308] border-[#ca8a04]',
        swatchClass: 'bg-[#eab308] border-[#ca8a04]'
    },
    testing: {
        label: { pt: 'Em ensaios', en: 'Under testing' },
        baseClass: 'bg-[#0d9488] border-[#0f766e]',
        optionClass: 'bg-[#0d9488] border-[#0f766e]',
        swatchClass: 'bg-[#0d9488] border-[#0f766e]'
    },
    delivered: {
        label: { pt: 'Entregue', en: 'Delivered' },
        baseClass: 'bg-[#22c55e] border-[#16a34a]',
        optionClass: 'bg-[#22c55e] border-[#16a34a]',
        swatchClass: 'bg-[#22c55e] border-[#16a34a]'
    }
};

const STATUS_LEGEND_ORDER = ['not_started', 'manufacturing', 'testing', 'delivered'];

const StaticTrain = ({ carsPerUnit = 10, muted = false }) => {
    const middleUnits = Math.max(0, carsPerUnit - 2);

    return (
        <div className={`flex flex-col items-center ${muted ? 'opacity-45 saturate-50' : ''}`}>
            <img src={frontcar} alt="" className="w-[6px] md:w-[7px] h-auto" style={{ transform: 'scaleY(-1)' }} />

            {Array.from({ length: middleUnits }).map((_, idx) => (
                <React.Fragment key={idx}>
                    <div className="my-[1px] flex items-center justify-center">
                        <div className="w-[6px] md:w-[7px] h-[1px] bg-slate-900 rounded-[1px]" />
                    </div>
                    <img src={middlecar} alt="" className="w-[6px] md:w-[7px] h-auto" />
                </React.Fragment>
            ))}

            <div className="my-[1px] flex items-center justify-center">
                <div className="w-[6px] md:w-[7px] h-[1px] bg-slate-900 rounded-[1px]" />
            </div>
            <img src={frontcar} alt="" className="w-[6px] md:w-[7px] h-auto" />
        </div>
    );
};

const UnitStatusBox = ({ unit, lang }) => {
    const meta = UNIT_STATUS_META[unit.status] || UNIT_STATUS_META.not_started;
    const isPT = lang === 'pt';
    const isUnexercisedOption = unit.tier === 'option' && unit.status === 'not_started';
    const boxStyleClass = unit.tier === 'option' ? meta.optionClass : meta.baseClass;

    const unitHeading = unit.tier === 'option'
        ? (isPT ? `Opção #${unit.unitNumber}` : `Option #${unit.unitNumber}`)
        : (isPT ? `Unidade #${unit.unitNumber}` : `Unit #${unit.unitNumber}`);

    const statusText = isUnexercisedOption
        ? meta.optionLabel[isPT ? 'pt' : 'en']
        : meta.label[isPT ? 'pt' : 'en'];

    const tooltipContent = (
        <div className="space-y-0.5">
            <div className="font-semibold text-white">{unitHeading}</div>
            <div className="text-[11px] text-slate-300">{statusText}</div>
            {unit.note && <div className="text-[11px] text-slate-400">{unit.note}</div>}
        </div>
    );

    return (
        <FloatingTooltip content={tooltipContent} placement="right">
            <button
                type="button"
                aria-label={`${unitHeading}: ${statusText}`}
                className={`mt-2 w-2.5 h-2.5 md:w-3 md:h-3 rounded-[2px] border transition-transform duration-150 hover:scale-125 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 cursor-help ${boxStyleClass}`}
            />
        </FloatingTooltip>
    );
};

const TrainCluster = ({ units, carsPerUnit, muted = false, lang = 'pt', trainMeasureRef = null }) => (
    <div className="flex flex-nowrap items-start gap-2 md:gap-3">
        {units.map((unit, idx) => (
            <div key={unit.id} className="flex flex-col items-center">
                <div ref={idx === 0 ? trainMeasureRef : undefined}>
                    <StaticTrain carsPerUnit={carsPerUnit} muted={muted} />
                </div>
                <UnitStatusBox unit={unit} lang={lang} />
            </div>
        ))}
    </div>
);

const ComboiosMapView = ({ lang, rollingStock, topReserve = 0 }) => {
    const baseUnits = rollingStock?.baseUnits ?? 12;
    const optionUnits = rollingStock?.optionUnits ?? 8;
    const carsPerUnit = rollingStock?.carsPerUnit ?? 10;
    const unitLengthLabel = rollingStock?.unitLengthLabel || (lang === 'pt' ? '~ 200 metros' : '~ 200 meters');
    const topSpacing = 20;

    const baseUnitList = useMemo(
        () => rollingStock?.baseUnitList || Array.from({ length: baseUnits }, (_, idx) => ({
            id: `base-${idx + 1}`,
            tier: 'base',
            unitNumber: idx + 1,
            status: 'not_started',
            note: null
        })),
        [rollingStock?.baseUnitList, baseUnits]
    );

    const optionUnitList = useMemo(
        () => rollingStock?.optionUnitList || Array.from({ length: optionUnits }, (_, idx) => ({
            id: `option-${idx + 1}`,
            tier: 'option',
            unitNumber: idx + 1,
            status: 'not_started',
            note: null
        })),
        [rollingStock?.optionUnitList, optionUnits]
    );

    const statusCounts = useMemo(() => {
        const counts = {
            not_started: 0,
            manufacturing: 0,
            testing: 0,
            delivered: 0
        };
        for (const unit of [...baseUnitList, ...optionUnitList]) {
            counts[unit.status] = (counts[unit.status] || 0) + 1;
        }
        return counts;
    }, [baseUnitList, optionUnitList]);

    const viewportRef = useRef(null);
    const rowRef = useRef(null);
    const primaryTrainMeasureRef = useRef(null);
    const [scale, setScale] = useState(null);
    const [trainBlockHeight, setTrainBlockHeight] = useState(0);

    const viewportSize = useResizeObserver({ ref: viewportRef });
    const rowSize = useResizeObserver({ ref: rowRef });
    const trainMeasureSize = useResizeObserver({ ref: primaryTrainMeasureRef });

    useLayoutEffect(() => {
        const viewport = viewportRef.current;
        const row = rowRef.current;
        if (!viewport || !row) return;

        const availableHeight = viewport.clientHeight;
        const availableWidth = viewport.clientWidth;
        const naturalHeight = row.offsetHeight;
        const naturalWidth = row.offsetWidth;
        const measuredTrainHeight = primaryTrainMeasureRef.current?.offsetHeight || 0;

        if (!availableHeight || !availableWidth || !naturalHeight || !naturalWidth) return;

        if (measuredTrainHeight > 0) {
            setTrainBlockHeight((prev) => (
                Math.abs(measuredTrainHeight - prev) > 1 ? measuredTrainHeight : prev
            ));
        }

        const scaleY = (availableHeight - 8) / naturalHeight;
        const scaleX = (availableWidth - 8) / naturalWidth;
        const next = Math.min(1, Math.min(scaleX, scaleY));

        setScale(Number.isFinite(next) && next > 0 ? next : 0.0001);
    }, [
        topReserve,
        viewportSize.width,
        viewportSize.height,
        rowSize.width,
        rowSize.height,
        trainMeasureSize.height
    ]);

    const isPT = lang === 'pt';

    return (
        <div
            className="relative h-full w-full flex flex-col justify-between px-2 md:px-4 pb-4"
            style={{ paddingTop: Math.max(0, topReserve + topSpacing) }}
        >
            <div
                ref={viewportRef}
                className="relative flex-1 min-h-0 w-full flex items-center justify-center overflow-visible"
            >
                <div
                    ref={rowRef}
                    className="flex items-start justify-center gap-3 md:gap-8 origin-center"
                    style={{ transform: `scale(${scale ?? 1})`, opacity: scale === null ? 0 : 1 }}
                >
                    <div
                        className="flex items-end gap-0 text-slate-600 shrink-0"
                        style={{ height: trainBlockHeight ? `${trainBlockHeight}px` : '540px' }}
                    >
                        <div className="h-full flex items-center">
                            <p className="origin-center -rotate-90 whitespace-nowrap text-[11px] md:text-xs font-semibold uppercase tracking-wide leading-none shrink-0">
                                {unitLengthLabel}
                            </p>
                        </div>
                        <div className="relative h-full w-6 shrink-0 -ml-4 md:-ml-6">
                            <div className="absolute left-3 top-0 w-4 border-t-2 border-slate-500 -translate-x-1/2" />
                            <div className="absolute left-3 top-0 bottom-0 border-l-2 border-slate-500 -translate-x-1/2" />
                            <div className="absolute left-3 bottom-0 w-4 border-b-2 border-slate-500 -translate-x-1/2" />
                        </div>
                    </div>

                    <div className="shrink-0">
                        <TrainCluster
                            units={baseUnitList}
                            carsPerUnit={carsPerUnit}
                            lang={lang}
                            trainMeasureRef={primaryTrainMeasureRef}
                        />
                    </div>

                    <div
                        className="flex items-center shrink-0"
                        style={{ height: trainBlockHeight ? `${trainBlockHeight}px` : '540px' }}
                    >
                        <span className="text-3xl md:text-5xl font-black text-slate-500 leading-none">+</span>
                    </div>

                    <div className="shrink-0">
                        <TrainCluster
                            units={optionUnitList}
                            carsPerUnit={carsPerUnit}
                            muted
                            lang={lang}
                        />
                    </div>
                </div>
            </div>

            <div className="shrink-0 pt-2 flex justify-center">
                <div className="inline-flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 px-3.5 py-2 rounded-xl bg-white/90 backdrop-blur-sm border border-slate-200/80 shadow-sm text-[11px] font-semibold text-slate-600">
                    {STATUS_LEGEND_ORDER.map((statusKey) => {
                        const meta = UNIT_STATUS_META[statusKey];
                        return (
                            <div key={statusKey} className="inline-flex items-center gap-1.5">
                                <span className={`w-2.5 h-2.5 rounded-[2px] border shrink-0 ${meta.swatchClass}`} />
                                <span>{meta.label[isPT ? 'pt' : 'en']}</span>
                                <span className="text-slate-400 font-mono">({statusCounts[statusKey]})</span>
                            </div>
                        );
                    })}
                    <div className="inline-flex items-center gap-1.5 pl-2 border-l border-slate-200 text-slate-500">
                        <span className="w-2.5 h-2.5 rounded-[2px] border border-dashed border-slate-400 bg-white/70 shrink-0" />
                        <span>{isPT ? 'Opção' : 'Option'}</span>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ComboiosMapView;
