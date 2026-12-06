const LegendItem = ({ status }) => (
    <div className="flex items-center gap-2">
        <div
            className="w-3 h-3 rounded-full shadow-sm shrink-0"
            style={{ backgroundColor: status.hex }}
        />
        <span className="text-[10px] font-medium text-slate-600 break-words">
            {status.label}
        </span>
    </div>
);

export default LegendItem;
