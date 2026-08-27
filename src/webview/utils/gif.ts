/**
 * gif.ts
 * ---------------------------------------------------------------------------
 * Minimal, dependency-free GIF decoder for the webview screens.
 *
 * Canvas2D cannot animate a GIF: `drawImage(img, ...)` renders only the
 * first frame, no matter how many frames the GIF has. To let the animated
 * bird GIFs (brown-bird / cute-bird / parrot-bird) flap their wings in the
 * stars scene we decode the GIF client-side into per-frame RGBA buffers,
 * then convert each buffer into a <canvas> texture the screen animates
 * exactly like its numbered PNG sprites.
 *
 * Supports everything the shipped bird GIFs use (GIF87a/89a):
 *   - Global and local color tables
 *   - Graphics Control Extension (frame delay + transparency)
 *   - Interlaced images
 *   - Disposal methods 0/1/2/3 (keep / keep / background / previous)
 *   - LZW variable-width codes with GIF's early-change behavior
 *
 * The core `decodeGif()` is pure (bytes in → RGBA frames out) so it runs
 * identically in the webview and headlessly in Node for testing.
 * ---------------------------------------------------------------------------
 */

export interface DecodedGifFrame {
    /** Frame delay in milliseconds (from the Graphics Control Extension). */
    delayMs: number;
    /** RGBA pixels, length = width * height * 4. Fully transparent = alpha 0. */
    pixels: Uint8ClampedArray;
}

export interface DecodedGif {
    /** Logical screen width (px). */
    width: number;
    /** Logical screen height (px). */
    height: number;
    /** Every frame, fully composited over the previous ones. */
    frames: DecodedGifFrame[];
}

/**
 * Decodes an animated GIF into fully-composited RGBA frames.
 *
 * @param data - raw GIF file bytes
 * @returns decoded frames, or `null` when the bytes are not a GIF or the
 *          stream is too malformed to parse.
 */
export function decodeGif(data: Uint8Array): DecodedGif | null {
    if (data.length < 13) {
        return null;
    }
    // 'GIF' signature + 87a/89a version.
    if (data[0] !== 0x47 || data[1] !== 0x49 || data[2] !== 0x46) {
        return null;
    }
    const version = String.fromCharCode(data[3], data[4], data[5]);
    if (version !== '87a' && version !== '89a') {
        return null;
    }

    let pos = 6;

    // Logical Screen Descriptor.
    const width = readU16(data, pos); pos += 2;
    const height = readU16(data, pos); pos += 2;
    if (width <= 0 || height <= 0 || width > 4096 || height > 4096) {
        return null;
    }

    const screenPacked = data[pos++];
    const hasGlobalTable = (screenPacked & 0x80) !== 0;
    const gctSize = hasGlobalTable ? 2 << (screenPacked & 0x07) : 0;
    pos += 1; // background color index
    pos += 1; // pixel aspect ratio

    let globalTable: number[] | null = null;
    if (hasGlobalTable) {
        globalTable = readColorTable(data, pos, gctSize);
        pos += gctSize * 3;
    }

    // Full logical-screen accumulation buffer. Frames are composited here
    // one on top of another, honoring each frame's disposal method.
    const canvas = new Uint8ClampedArray(width * height * 4);

    const frames: DecodedGifFrame[] = [];

    // State from the most recent Graphics Control Extension.
    let pendingDelay = 0;
    let pendingTransparent = -1;
    let pendingDisposal = 0;

    // State of the PREVIOUS frame (its disposal is applied before drawing).
    let prevDisposal = 0;
    let prevLeft = 0;
    let prevTop = 0;
    let prevW = 0;
    let prevH = 0;
    let prevSnapshot: Uint8ClampedArray | null = null;

    while (pos < data.length) {
        const block = data[pos++];

        if (block === 0x3b) {
            break; // trailer
        }

        if (block === 0x21) {
            // Extension.
            const label = data[pos++];
            if (label === 0xf9) {
                // Graphics Control Extension.
                const size = data[pos++];
                const packed = data[pos++];
                pendingDisposal = (packed >> 2) & 0x07;
                pendingDelay = readU16(data, pos) * 10; // centiseconds → ms
                pos += 2;
                pendingTransparent = (packed & 0x01) !== 0 ? data[pos] : -1;
                pos += 1; // past the transparent color index
                pos += Math.max(0, size - 4); // skip any extra bytes
                pos += 1; // block terminator (0x00)
            } else {
                // Comment / application / plain-text extension: skip payload.
                pos = skipSubBlocks(data, pos);
            }
        } else if (block === 0x2c) {
            // Image Descriptor.
            const left = readU16(data, pos); pos += 2;
            const top = readU16(data, pos); pos += 2;
            const fw = readU16(data, pos); pos += 2;
            const fh = readU16(data, pos); pos += 2;
            if (fw <= 0 || fh <= 0) {
                return null;
            }
            const imgPacked = data[pos++];
            const hasLocalTable = (imgPacked & 0x80) !== 0;
            const interlaced = (imgPacked & 0x40) !== 0;
            const lctSize = hasLocalTable ? 2 << (imgPacked & 0x07) : 0;

            let table = globalTable;
            if (hasLocalTable) {
                table = readColorTable(data, pos, lctSize);
                pos += lctSize * 3;
            }
            if (!table) {
                return null; // no color table — cannot render
            }

            const minCodeSize = data[pos++];
            const subBlocks = readSubBlocks(data, pos);
            pos = subBlocks.pos;

            // 1) Dispose the PREVIOUS frame's area before drawing this one.
            if (prevDisposal === 2) {
                clearRect(canvas, width, height, prevLeft, prevTop, prevW, prevH);
            } else if (prevDisposal === 3 && prevSnapshot) {
                canvas.set(prevSnapshot);
            }

            // 2) If THIS frame restores-to-previous, snapshot the buffer
            //    before overwriting it (used by the next frame).
            if (pendingDisposal === 3) {
                prevSnapshot = canvas.slice();
            }

            // 3) LZW-decompress the frame's pixel indices.
            const indices = lzwDecode(minCodeSize, subBlocks.data, fw * fh);

            // 4) Paint the pixels (deinterlaced, honoring transparency).
            for (let srcY = 0; srcY < fh; srcY++) {
                const row = interlaced ? interlacedRow(srcY, fh) : srcY;
                const dstY = top + row;
                if (dstY < 0 || dstY >= height) {
                    continue;
                }
                for (let srcX = 0; srcX < fw; srcX++) {
                    const dstX = left + srcX;
                    if (dstX < 0 || dstX >= width) {
                        continue;
                    }
                    const idx = indices[srcY * fw + srcX];
                    if (idx === undefined || idx === pendingTransparent) {
                        continue;
                    }
                    const entry = idx * 3;
                    if (entry + 2 >= table.length) {
                        continue;
                    }
                    const out = (dstY * width + dstX) * 4;
                    canvas[out] = table[entry];
                    canvas[out + 1] = table[entry + 1];
                    canvas[out + 2] = table[entry + 2];
                    canvas[out + 3] = 255;
                }
            }

            frames.push({ delayMs: pendingDelay, pixels: canvas.slice() });

            prevDisposal = pendingDisposal;
            prevLeft = left;
            prevTop = top;
            prevW = fw;
            prevH = fh;
            pendingDelay = 0;
            pendingTransparent = -1;
            pendingDisposal = 0;
        } else {
            return null; // unknown block — bail out safely
        }
    }

    if (frames.length === 0) {
        return null;
    }
    return { width, height, frames };
}

/** Reads a little-endian 16-bit unsigned value (0 when out of bounds). */
function readU16(data: Uint8Array, pos: number): number {
    return pos + 1 < data.length ? data[pos] | (data[pos + 1] << 8) : 0;
}

/** Reads a color table (flat RGB triplets) with bounds-guarded reads. */
function readColorTable(data: Uint8Array, start: number, numEntries: number): number[] {
    const table = new Array<number>(numEntries * 3).fill(0);
    for (let i = 0; i < table.length; i++) {
        if (start + i < data.length) {
            table[i] = data[start + i];
        }
    }
    return table;
}

/** Skips a chain of sub-blocks; returns the position after the 0x00 terminator. */
function skipSubBlocks(data: Uint8Array, start: number): number {
    let pos = start;
    for (;;) {
        if (pos >= data.length) {
            return data.length;
        }
        const size = data[pos++];
        if (size === 0) {
            return pos;
        }
        pos += size;
    }
}

/** Concatenates a chain of sub-blocks into one buffer; returns the new position. */
function readSubBlocks(data: Uint8Array, start: number): { data: Uint8Array; pos: number } {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let pos = start;
    for (;;) {
        if (pos >= data.length) {
            break;
        }
        const size = data[pos++];
        if (size === 0) {
            break;
        }
        const chunk = data.subarray(pos, pos + size);
        chunks.push(chunk);
        total += chunk.length;
        pos += chunk.length;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.length;
    }
    return { data: out, pos };
}

/** Clears a rectangle to fully transparent (disposal method 2). */
function clearRect(
    canvas: Uint8ClampedArray,
    width: number,
    height: number,
    left: number,
    top: number,
    w: number,
    h: number,
): void {
    for (let y = Math.max(0, top); y < Math.min(height, top + h); y++) {
        const rowStart = y * width;
        for (let x = Math.max(0, left); x < Math.min(width, left + w); x++) {
            const out = (rowStart + x) * 4;
            canvas[out] = 0;
            canvas[out + 1] = 0;
            canvas[out + 2] = 0;
            canvas[out + 3] = 0;
        }
    }
}

/**
 * Maps a deinterlaced row index to its real row position.
 * GIF interlace stores rows in 4 passes: 8, 8, 4, 2 spacing.
 */
function interlacedRow(index: number, height: number): number {
    const pass1 = Math.ceil(height / 8);
    if (index < pass1) {
        return index * 8;
    }
    const pass2 = Math.ceil(height / 8);
    if (index < pass1 + pass2) {
        return (index - pass1) * 8 + 4;
    }
    const pass3 = Math.ceil(height / 4);
    if (index < pass1 + pass2 + pass3) {
        return (index - pass1 - pass2) * 4 + 2;
    }
    return (index - pass1 - pass2 - pass3) * 2 + 1;
}

/**
 * GIF LZW decompression (variable-width codes with early-change behavior).
 *
 * The code width grows by one bit as soon as the dictionary reaches
 * `1 << codeSize` entries — matching giflib / omggif so real-world GIFs
 * (including the delta-optimized bird GIFs) decode correctly.
 *
 * @param minCodeSize - LZW minimum code size from the image descriptor
 * @param data        - concatenated compressed sub-block bytes
 * @param pixelCount  - expected number of pixels (frame width × height)
 * @returns palette indices, one per pixel (possibly fewer on truncated data)
 */
function lzwDecode(minCodeSize: number, data: Uint8Array, pixelCount: number): number[] {
    // Guard against malformed headers; GIF min code size is 2..8.
    const safeMin = minCodeSize < 2 || minCodeSize > 8 ? 8 : minCodeSize;

    const clearCode = 1 << safeMin;
    const endCode = clearCode + 1;

    let codeSize = safeMin + 1;
    let codeMask = (1 << codeSize) - 1;

    const output: number[] = [];
    const dictionary: number[][] = [];
    let dictNext = 0;

    let bitBuffer = 0;
    let bitCount = 0;
    let pos = 0;

    const readCode = (): number => {
        while (bitCount < codeSize) {
            if (pos >= data.length) {
                return endCode; // guard: treat EOF as end-of-information
            }
            bitBuffer |= data[pos++] << bitCount;
            bitCount += 8;
        }
        const code = bitBuffer & codeMask;
        bitBuffer >>>= codeSize;
        bitCount -= codeSize;
        return code;
    };

    const resetDictionary = () => {
        dictionary.length = 0;
        for (let i = 0; i < clearCode; i++) {
            dictionary.push([i]);
        }
        // Reserve the clear-code and end-code slots so array indices match
        // code values (entry N lives at dictionary[N]).
        dictionary.push([]); // reserved: clear code
        dictionary.push([]); // reserved: end of information
        dictNext = endCode + 1;
        codeSize = safeMin + 1;
        codeMask = (1 << codeSize) - 1;
    };
    resetDictionary();

    let prevCode = -1;

    for (;;) {
        const code = readCode();
        if (code === endCode) {
            break;
        }
        if (code === clearCode) {
            resetDictionary();
            prevCode = -1;
            continue;
        }

        if (prevCode === -1) {
            // First literal after a clear — no dictionary entry is added.
            if (code >= clearCode) {
                break; // malformed
            }
            output.push(dictionary[code][0]);
            prevCode = code;
            continue;
        }

        let entry: number[];
        if (code < dictNext) {
            entry = dictionary[code];
        } else if (code === dictNext) {
            // "KwKwK" case: the next code equals the entry about to be added
            // (previous entry followed by its own first pixel).
            const prevEntry = dictionary[prevCode];
            entry = prevEntry.concat(prevEntry[0]);
        } else {
            break; // malformed code
        }

        for (let i = 0; i < entry.length; i++) {
            output.push(entry[i]);
            if (output.length >= pixelCount) {
                break;
            }
        }
        if (output.length >= pixelCount) {
            break;
        }

        // Add the new dictionary entry: previous entry + first pixel of current.
        dictionary.push(dictionary[prevCode].concat(entry[0]));
        dictNext++;
        prevCode = code;

        // Early-change: widen the code when the table fills up.
        if (dictNext === (1 << codeSize) && codeSize < 12) {
            codeSize++;
            codeMask = (1 << codeSize) - 1;
        }
    }

    return output;
}
