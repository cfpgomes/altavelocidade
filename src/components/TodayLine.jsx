const TodayLine = ({ percent, label, orientation = 'horizontal' }) => {
    if (orientation === 'vertical') {
        return (
            <div
                className="absolute left-0 right-0 h-0.5 z-20 bg-red-500 pointer-events-none"
                style={{ top: `${percent}%` }}
            >
                <span className="absolute right-1 -translate-y-1/2 text-[10px] font-mono font-semibold text-white bg-red-500 px-1.5 py-0.5 rounded shadow-md whitespace-nowrap">
                    {label}
                </span>
            </div>
        );
    }

    return (
        <div
            className="absolute -top-8 bottom-0 w-0.5 z-20 bg-red-500 pointer-events-none"
            style={{ left: `${percent}%` }}
        >
            <div className="absolute -top-5 left-0">
                <span className="absolute -translate-x-1/2 text-[11px] font-mono font-semibold text-white bg-red-500 px-1.5 py-0.5 rounded-md shadow-md whitespace-nowrap">
                    {label}
                </span>
            </div>
        </div>
    );
};

export default TodayLine;
