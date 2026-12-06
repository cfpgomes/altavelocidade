import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
    WATERMARK_URL,
    computeSquareCrop,
    encodeGif89a
} from './timelapseExport.js';

describe('timelapseExport helpers', () => {
    it('computes clamped square crop for 1x desktop and 3x HiDPI mobile canvases', () => {
        // 1x desktop: map 1280x800, square centered 480x480
        const desktop = computeSquareCrop(
            1280,
            800,
            { left: 0, top: 0, width: 1280, height: 800 },
            { left: 400, top: 160, width: 480, height: 480 }
        );
        expect(desktop).toEqual({ sx: 400, sy: 160, sSize: 480 });

        // 3x HiDPI phone: CSS 360x740 -> WebGL canvas 1080x2220, square 320x320 at (20, 140)
        const mobile = computeSquareCrop(
            1080,
            2220,
            { left: 0, top: 0, width: 360, height: 740 },
            { left: 20, top: 140, width: 320, height: 320 }
        );
        expect(mobile).toEqual({ sx: 60, sy: 420, sSize: 960 });

        expect(WATERMARK_URL).toBe('cfpgomes.github.io/altavelocidade');
    });

    it('encodes multi-frame RGBA buffers into a valid animated GIF89a decodable by sharp', async () => {
        const width = 64;
        const height = 64;

        const makeFrame = (seed) => {
            const rgba = new Uint8ClampedArray(width * height * 4);
            for (let y = 0; y < height; y += 1) {
                for (let x = 0; x < width; x += 1) {
                    const idx = (y * width + x) * 4;
                    rgba[idx] = (x * 4 + seed * 60) & 0xff;
                    rgba[idx + 1] = (y * 4 + seed * 30) & 0xff;
                    rgba[idx + 2] = ((x + y) * 2) & 0xff;
                    rgba[idx + 3] = 255;
                }
            }
            return rgba;
        };

        const gifBytes = encodeGif89a([makeFrame(0), makeFrame(1)], {
            width,
            height,
            delayCs: 80
        });

        expect(String.fromCharCode(...gifBytes.slice(0, 6))).toBe('GIF89a');
        expect(Buffer.from(gifBytes).includes(Buffer.from('NETSCAPE2.0'))).toBe(true);
        expect(gifBytes[gifBytes.length - 1]).toBe(0x3b);

        const meta = await sharp(Buffer.from(gifBytes), { animated: true }).metadata();
        expect(meta.format).toBe('gif');
        expect(meta.width).toBe(width);
        expect(meta.pageHeight).toBe(height);
        expect(meta.pages).toBe(2);
    });
});
