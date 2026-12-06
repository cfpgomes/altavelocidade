export const WATERMARK_URL = 'cfpgomes.github.io/altavelocidade';

/**
 * Maps the CSS pixel bounds of the square viewfinder relative to the MapLibre
 * container into clamped physical WebGL canvas pixel crop coordinates.
 */
export function computeSquareCrop(canvasWidth, canvasHeight, mapRect, squareRect) {
    if (!mapRect?.width || !mapRect?.height || !squareRect?.width || !squareRect?.height) {
        const fallbackSize = Math.min(canvasWidth, canvasHeight);
        return {
            sx: Math.floor((canvasWidth - fallbackSize) / 2),
            sy: Math.floor((canvasHeight - fallbackSize) / 2),
            sSize: fallbackSize
        };
    }

    const scaleX = canvasWidth / mapRect.width;
    const scaleY = canvasHeight / mapRect.height;

    const rawLeft = Math.round((squareRect.left - mapRect.left) * scaleX);
    const rawTop = Math.round((squareRect.top - mapRect.top) * scaleY);
    const rawSize = Math.round(Math.min(squareRect.width * scaleX, squareRect.height * scaleY));

    const maxSize = Math.min(canvasWidth, canvasHeight);
    const sSize = Math.max(1, Math.min(rawSize, maxSize));
    const sx = Math.max(0, Math.min(canvasWidth - sSize, rawLeft));
    const sy = Math.max(0, Math.min(canvasHeight - sSize, rawTop));

    return { sx, sy, sSize };
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
}

/**
 * Draws the month/PK badge (top-left), attribution (bottom-left),
 * and website watermark (bottom-right) onto an export square canvas.
 */
export function drawExportFrameOverlay(
    ctx,
    size,
    { month, pkKm, watermarkUrl = WATERMARK_URL } = {}
) {
    const pad = Math.round(size * 0.032);
    const fontFamily = '"Atkinson Hyperlegible Next", system-ui, -apple-system, sans-serif';
    const monoFontFamily = '"Atkinson Hyperlegible Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

    ctx.save();
    ctx.textBaseline = 'middle';

    // Top-left month & PK pill
    if (month) {
        const label = Number.isFinite(pkKm) ? `${month}  ·  PK ${pkKm.toFixed(1)} km` : month;
        const fontSize = Math.max(12, Math.round(size * 0.03));
        ctx.font = `700 ${fontSize}px ${monoFontFamily}`;
        const textW = ctx.measureText(label).width;
        const pillH = Math.round(fontSize * 1.85);
        const pillW = Math.round(textW + fontSize * 1.3);

        drawRoundedRectPath(ctx, pad, pad, pillW, pillH, pillH / 2);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.fillText(label, pad + fontSize * 0.65, pad + pillH / 2 + 0.5);
    }

    // Bottom-left compact source attribution
    const attrSize = Math.max(9, Math.round(size * 0.018));
    ctx.font = `600 ${attrSize}px ${fontFamily}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillText('Sentinel-2 · OpenFreeMap', pad + 1, size - pad - attrSize * 0.45 + 1);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
    ctx.fillText('Sentinel-2 · OpenFreeMap', pad, size - pad - attrSize * 0.45);

    // Bottom-right corner website watermark pill
    if (watermarkUrl) {
        const wmSize = Math.max(11, Math.round(size * 0.023));
        ctx.font = `600 ${wmSize}px ${fontFamily}`;
        const wmTextW = ctx.measureText(watermarkUrl).width;
        const wmH = Math.round(wmSize * 1.75);
        const wmW = Math.round(wmTextW + wmSize * 1.15);
        const wx = size - pad - wmW;
        const wy = size - pad - wmH;

        drawRoundedRectPath(ctx, wx, wy, wmW, wmH, 8);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'left';
        ctx.fillText(watermarkUrl, wx + wmSize * 0.57, wy + wmH / 2 + 0.5);
    }

    ctx.restore();
}

function buildMedianCutPalette(rgbaFrames, maxSamples = 32000) {
    let totalPixels = 0;
    for (const frame of rgbaFrames) {
        totalPixels += Math.floor(frame.length / 4);
    }
    const step = Math.max(1, Math.floor(totalPixels / maxSamples));

    const samples = [];
    let cursor = 0;
    for (const frame of rgbaFrames) {
        const count = Math.floor(frame.length / 4);
        for (let i = 0; i < count; i += 1) {
            if (cursor % step === 0) {
                const off = i * 4;
                samples.push([frame[off], frame[off + 1], frame[off + 2]]);
            }
            cursor += 1;
        }
    }

    if (samples.length === 0) {
        const fallback = new Uint8Array(256 * 3);
        return fallback;
    }

    const bucketRange = (bucket) => {
        let minR = 255;
        let maxR = 0;
        let minG = 255;
        let maxG = 0;
        let minB = 255;
        let maxB = 0;
        for (let i = 0; i < bucket.length; i += 1) {
            const [r, g, b] = bucket[i];
            if (r < minR) minR = r;
            if (r > maxR) maxR = r;
            if (g < minG) minG = g;
            if (g > maxG) maxG = g;
            if (b < minB) minB = b;
            if (b > maxB) maxB = b;
        }
        const rr = maxR - minR;
        const rg = maxG - minG;
        const rb = maxB - minB;
        const maxSpan = Math.max(rr, rg, rb);
        const channel = rr === maxSpan ? 0 : rg === maxSpan ? 1 : 2;
        return { maxSpan, channel };
    };

    const buckets = [samples];
    while (buckets.length < 256) {
        let bestIdx = -1;
        let bestScore = 0;
        let bestChannel = 0;

        for (let i = 0; i < buckets.length; i += 1) {
            const b = buckets[i];
            if (b.length < 2) continue;
            const { maxSpan, channel } = bucketRange(b);
            if (maxSpan === 0) continue;
            const score = maxSpan * Math.sqrt(b.length);
            if (score > bestScore) {
                bestScore = score;
                bestIdx = i;
                bestChannel = channel;
            }
        }

        if (bestIdx === -1) break;
        const target = buckets.splice(bestIdx, 1)[0];
        target.sort((a, b) => a[bestChannel] - b[bestChannel]);
        const mid = Math.floor(target.length / 2);
        buckets.push(target.slice(0, mid), target.slice(mid));
    }

    const palette = new Uint8Array(256 * 3);
    for (let i = 0; i < buckets.length && i < 256; i += 1) {
        const b = buckets[i];
        let sr = 0;
        let sg = 0;
        let sb = 0;
        for (let j = 0; j < b.length; j += 1) {
            sr += b[j][0];
            sg += b[j][1];
            sb += b[j][2];
        }
        palette[i * 3] = Math.round(sr / b.length);
        palette[i * 3 + 1] = Math.round(sg / b.length);
        palette[i * 3 + 2] = Math.round(sb / b.length);
    }

    return palette;
}

function mapFramesToPaletteIndices(rgbaFrames, palette) {
    const rgb555Lut = new Int16Array(32768).fill(-1);

    const lookup = (r, g, b) => {
        const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        const cached = rgb555Lut[key];
        if (cached !== -1) return cached;

        const qr = ((r >> 3) << 3) + 4;
        const qg = ((g >> 3) << 3) + 4;
        const qb = ((b >> 3) << 3) + 4;
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < 256; i += 1) {
            const dr = qr - palette[i * 3];
            const dg = qg - palette[i * 3 + 1];
            const db = qb - palette[i * 3 + 2];
            const d = dr * dr + dg * dg + db * db;
            if (d < bestDist) {
                bestDist = d;
                bestIdx = i;
            }
        }
        rgb555Lut[key] = bestIdx;
        return bestIdx;
    };

    return rgbaFrames.map((frame) => {
        const count = Math.floor(frame.length / 4);
        const indices = new Uint8Array(count);
        for (let i = 0; i < count; i += 1) {
            const off = i * 4;
            indices[i] = lookup(frame[off], frame[off + 1], frame[off + 2]);
        }
        return indices;
    });
}

function lzwEncodeIndices(indices, minCodeSize = 8) {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    const HASH_SIZE = 8192;
    const hashKeys = new Int32Array(HASH_SIZE).fill(-1);
    const hashVals = new Int16Array(HASH_SIZE);

    const outBytes = [];
    let bitBuf = 0;
    let bitCount = 0;

    const writeBits = (code, bits) => {
        bitBuf |= code << bitCount;
        bitCount += bits;
        while (bitCount >= 8) {
            outBytes.push(bitBuf & 0xff);
            bitBuf >>= 8;
            bitCount -= 8;
        }
    };

    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;

    const resetTable = () => {
        hashKeys.fill(-1);
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
    };

    writeBits(clearCode, codeSize);
    let prefix = indices[0] ?? 0;

    for (let i = 1; i < indices.length; i += 1) {
        const k = indices[i];
        const key = (prefix << 8) | k;
        let slot = ((key * 2654435761) >>> 19) & (HASH_SIZE - 1);
        let found = -1;

        while (hashKeys[slot] !== -1) {
            if (hashKeys[slot] === key) {
                found = hashVals[slot];
                break;
            }
            slot = (slot + 1) & (HASH_SIZE - 1);
        }

        if (found !== -1) {
            prefix = found;
            continue;
        }

        writeBits(prefix, codeSize);

        if (nextCode < 4096) {
            hashKeys[slot] = key;
            hashVals[slot] = nextCode;
            nextCode += 1;
            if (nextCode > 1 << codeSize && codeSize < 12) {
                codeSize += 1;
            }
        } else {
            writeBits(clearCode, codeSize);
            resetTable();
        }

        prefix = k;
    }

    writeBits(prefix, codeSize);
    writeBits(eoiCode, codeSize);
    if (bitCount > 0) {
        outBytes.push(bitBuf & 0xff);
    }

    // Pack into GIF sub-blocks (<= 255 bytes each)
    const packed = [];
    for (let i = 0; i < outBytes.length; i += 255) {
        const len = Math.min(255, outBytes.length - i);
        packed.push(len);
        for (let j = 0; j < len; j += 1) {
            packed.push(outBytes[i + j]);
        }
    }
    packed.push(0);
    return packed;
}

/**
 * Encodes an array of RGBA pixel buffers (`width * height * 4` bytes each)
 * into a looping animated GIF89a Uint8Array.
 */
export function encodeGif89a(rgbaFrames, { width, height, delayCs = 100 } = {}) {
    if (!Array.isArray(rgbaFrames) || rgbaFrames.length === 0) {
        throw new Error('encodeGif89a requires at least one frame');
    }

    const palette = buildMedianCutPalette(rgbaFrames);
    const indexedFrames = mapFramesToPaletteIndices(rgbaFrames, palette);
    const bytes = [];

    const pushStr = (s) => {
        for (let i = 0; i < s.length; i += 1) bytes.push(s.charCodeAt(i));
    };
    const pushU16 = (v) => {
        bytes.push(v & 0xff, (v >> 8) & 0xff);
    };

    // Header + Logical Screen Descriptor (Global Color Table, 256 colors)
    pushStr('GIF89a');
    pushU16(width);
    pushU16(height);
    bytes.push(0xf7, 0x00, 0x00);

    // 256 * 3 Global Color Table
    for (let i = 0; i < palette.length; i += 1) {
        bytes.push(palette[i]);
    }

    // Netscape 2.0 Application Extension (infinite loop)
    bytes.push(0x21, 0xff, 0x0b);
    pushStr('NETSCAPE2.0');
    bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);

    const clampedDelay = Math.max(2, Math.round(delayCs));
    for (const indices of indexedFrames) {
        // Graphic Control Extension
        bytes.push(0x21, 0xf9, 0x04, 0x00);
        pushU16(clampedDelay);
        bytes.push(0x00, 0x00);

        // Image Descriptor
        bytes.push(0x2c);
        pushU16(0);
        pushU16(0);
        pushU16(width);
        pushU16(height);
        bytes.push(0x00);

        // LZW Minimum Code Size + Sub-blocks
        bytes.push(0x08);
        const lzwBlocks = lzwEncodeIndices(indices, 8);
        for (let i = 0; i < lzwBlocks.length; i += 1) {
            bytes.push(lzwBlocks[i]);
        }
    }

    bytes.push(0x3b);
    return Uint8Array.from(bytes);
}

export function getBestVideoMimeType() {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
        return null;
    }
    const candidates = [
        { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
        { mimeType: 'video/mp4', ext: 'mp4' },
        { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
        { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
        { mimeType: 'video/webm', ext: 'webm' }
    ];
    for (const candidate of candidates) {
        try {
            if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
                return candidate;
            }
        } catch {
            // ignore unsupported probe
        }
    }
    return null;
}

/**
 * Renders pre-composited frame canvases onto a recording canvas with crossfades
 * and encodes a downloadable MP4/WebM video via MediaRecorder.
 */
export async function encodeCanvasVideo(
    frameCanvases,
    { width = 720, height = 720, holdMs = 1000, fadeMs = 250, fps = 30 } = {}
) {
    if (!Array.isArray(frameCanvases) || frameCanvases.length === 0) {
        throw new Error('encodeCanvasVideo requires at least one frame');
    }
    const support = getBestVideoMimeType();
    if (!support) {
        throw new Error('Browser MediaRecorder video encoding is unavailable');
    }

    const recCanvas = document.createElement('canvas');
    recCanvas.width = width;
    recCanvas.height = height;
    const ctx = recCanvas.getContext('2d');
    const stream = recCanvas.captureStream(fps);

    const recorder = new MediaRecorder(stream, {
        mimeType: support.mimeType,
        videoBitsPerSecond: 3_500_000
    });

    const chunks = [];
    recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise((resolve, reject) => {
        recorder.onerror = (err) => reject(err?.error || new Error('Video recording failed'));
        recorder.onstop = () => {
            stream.getTracks().forEach((track) => track.stop());
            resolve({
                blob: new Blob(chunks, { type: support.mimeType }),
                ext: support.ext,
                mimeType: support.mimeType
            });
        };
    });

    const loops = frameCanvases.length <= 3 ? 2 : 1;
    const sequence = [];
    for (let l = 0; l < loops; l += 1) {
        for (let i = 0; i < frameCanvases.length; i += 1) {
            sequence.push(frameCanvases[i]);
        }
    }

    ctx.drawImage(sequence[0], 0, 0, width, height);
    recorder.start(100);

    const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));
    const effectiveFade = sequence.length > 1 ? Math.min(fadeMs, Math.floor(holdMs * 0.45)) : 0;

    for (let idx = 0; idx < sequence.length; idx += 1) {
        const curr = sequence[idx];
        ctx.globalAlpha = 1;
        ctx.drawImage(curr, 0, 0, width, height);
        await waitMs(holdMs);

        if (idx < sequence.length - 1 && effectiveFade > 0) {
            const next = sequence[idx + 1];
            const steps = Math.max(2, Math.round((effectiveFade / 1000) * fps));
            for (let s = 1; s <= steps; s += 1) {
                ctx.globalAlpha = 1;
                ctx.drawImage(curr, 0, 0, width, height);
                ctx.globalAlpha = s / steps;
                ctx.drawImage(next, 0, 0, width, height);
                await waitMs(effectiveFade / steps);
            }
            ctx.globalAlpha = 1;
        }
    }

    recorder.stop();
    return donePromise;
}

export function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return url;
}
