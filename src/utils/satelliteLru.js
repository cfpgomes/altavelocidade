/**
 * Bounded LRU tracker for WebGL satellite raster sources/layers.
 * Keeps at most `maxSize` months active in MapLibre while never evicting
 * explicitly pinned months (e.g. the baseline month during compare mode).
 */
export function createSatelliteMonthLru(maxSize = 3) {
    if (!Number.isInteger(maxSize) || maxSize < 1) {
        throw new RangeError('maxSize must be a positive integer');
    }

    const order = [];

    const touch = (month, pinned = []) => {
        const pinnedSet = new Set(pinned.filter(Boolean));
        const existingIdx = order.indexOf(month);
        const added = existingIdx === -1;

        if (!added) {
            order.splice(existingIdx, 1);
        }
        order.push(month);

        const evicted = [];
        while (order.length > maxSize) {
            const evictIdx = order.findIndex(
                (candidate) => candidate !== month && !pinnedSet.has(candidate)
            );
            if (evictIdx === -1) break;
            const [removed] = order.splice(evictIdx, 1);
            evicted.push(removed);
        }

        return {
            added,
            evicted,
            active: [...order]
        };
    };

    const has = (month) => order.includes(month);
    const list = () => [...order];
    const clear = () => {
        order.length = 0;
    };

    return {
        maxSize,
        touch,
        has,
        list,
        clear
    };
}
