import { cloneElement, isValidElement, useRef, useState } from 'react';
import {
    FloatingPortal,
    autoUpdate,
    offset,
    shift,
    size,
    useClientPoint,
    useDismiss,
    useFloating,
    useFocus,
    useHover,
    useInteractions,
    useRole
} from '@floating-ui/react';

const FloatingTooltip = ({ content, children, placement = 'right', followPointer = true, offsetPx = 12 }) => {
    const [isOpen, setIsOpen] = useState(false);
    const wasOpenOnPointerDownRef = useRef(false);

    const { refs, floatingStyles, context } = useFloating({
        open: isOpen,
        onOpenChange: setIsOpen,
        placement,
        whileElementsMounted: autoUpdate,
        middleware: [
            offset(offsetPx),
            size({
                padding: 12,
                apply({ availableWidth, elements }) {
                    const clampedWidth = Math.max(140, Math.min(272, Math.floor(availableWidth)));
                    Object.assign(elements.floating.style, {
                        maxWidth: `${clampedWidth}px`
                    });
                }
            }),
            shift({ padding: 12, mainAxis: true, crossAxis: true })
        ]
    });

    const hover = useHover(context, { move: false, mouseOnly: true });
    const focus = useFocus(context, { visibleOnly: true });
    const dismiss = useDismiss(context);
    const role = useRole(context, { role: 'tooltip' });
    const clientPoint = useClientPoint(context, { enabled: followPointer });
    const { getReferenceProps, getFloatingProps } = useInteractions([
        hover,
        focus,
        dismiss,
        role,
        clientPoint
    ]);

    if (!content || !isValidElement(children)) {
        return children;
    }

    const isLinkTrigger = children.type === 'a' && Boolean(children.props?.href);

    const trigger = cloneElement(
        children,
        getReferenceProps({
            ...children.props,
            ref: refs.setReference,
            onPointerDown: (e) => {
                wasOpenOnPointerDownRef.current = isOpen;
                children.props?.onPointerDown?.(e);
            },
            onClick: (e) => {
                const alreadyOpen = e.detail === 0 ? isOpen : wasOpenOnPointerDownRef.current;

                if (isLinkTrigger) {
                    if (!alreadyOpen) {
                        e.preventDefault();
                        setIsOpen(true);
                        return;
                    }
                    setIsOpen(false);
                } else if (e.detail !== 0) {
                    setIsOpen(!wasOpenOnPointerDownRef.current);
                }

                children.props?.onClick?.(e);
            }
        })
    );

    return (
        <>
            {trigger}
            {isOpen && (
                <FloatingPortal>
                    <div
                        ref={refs.setFloating}
                        style={floatingStyles}
                        {...getFloatingProps()}
                        className="z-50 pointer-events-none bg-slate-900 text-white px-3 py-2 rounded-lg shadow-xl text-xs sm:text-sm font-medium break-words"
                    >
                        {content}
                    </div>
                </FloatingPortal>
            )}
        </>
    );
};

export default FloatingTooltip;
