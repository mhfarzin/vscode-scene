/**
 * ClockScreen.ts
 * ---------------------------------------------------------------------------
 * A warm "lemon & coffee" Canvas2D analog clock scene.
 *
 * Renders:
 *   - The wall background image (`assets/screens/clock/wall.png`) drawn as a
 *     single cover image so the clock sits on the wall; falls back to a warm
 *     cream gradient when missing
 *   - A vintage cream/lemon dial with brown hour numerals, ticks, and a
 *     thicker golden rim
 *   - Tapered brown hour/minute hands plus a slim tapered amber second hand
 *   - A Seiko-style twin date window inside the dial near the bottom (month
 *     and day in two milky-white apertures, no year, hands drawn on top of
 *     them), following the `vscode-scene.clockLanguage` setting (English
 *     by default)
 *   - A small icon-only button floated in the top-left corner; clicking it
 *     toggles a compact popover showing hours:minutes:seconds worked since the VS Code
 *     session opened (from the host-injected `__SESSION_STARTED_AT__`)
 *
 * The static artwork (backdrop + dial) is baked into one offscreen canvas on
 * init/resize so each frame only composites it and redraws the hands/date/UI.
 * ---------------------------------------------------------------------------
 */

import { BaseScreen, ScreenConfig } from './BaseScreen';

// --------------------------------------------------------------------------
// Types
// --------------------------------------------------------------------------

/** A 24-bit RGB color. */
interface Rgb {
    r: number;
    g: number;
    b: number;
}

/** Cached geometry for the current canvas size. */
interface ClockLayout {
    /** Dial center X (px). */
    cx: number;
    /** Dial center Y (px). */
    cy: number;
    /** Dial radius (px). */
    r: number;
    /** Uniform UI scale factor derived from the dial radius. */
    scale: number;
}

/** Simple rectangle for click hit-testing. */
interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

// --------------------------------------------------------------------------
// Constants
// --------------------------------------------------------------------------

const TAU = Math.PI * 2;

/** Font stacks used for the dial numerals and UI text. */
const NUMERAL_FONT = 'Georgia, "Times New Roman", serif';
const TEXT_FONT = '"Segoe UI", Tahoma, sans-serif';

/** Right-to-left language subtags (used to lay out localized date text). */
const RTL_LANGUAGES = new Set(['ar', 'fa', 'he', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb']);

/** Warm lemon/coffee palette. */
const COLORS = {
    // Fallback backdrop (used only when the floral image fails to load).
    bgTop: '#f8f1de',
    bgBottom: '#ead8b2',
    halo: { r: 255, g: 205, b: 110 } as Rgb,
    haloAlpha: 0.24,
    vignetteAlpha: 0.14,

    // Dial + hands.
    faceCenter: '#fdf8e6',
    faceMid: '#f8edcb',
    faceEdge: '#e8d6a4',
    dialShadow: 'rgba(74, 47, 28, 0.24)',
    dialRim: '#b8823f',
    dialRimSoft: 'rgba(74, 47, 28, 0.22)',
    dialHairline: 'rgba(74, 47, 28, 0.12)',
    ink: { r: 74, g: 47, b: 28 } as Rgb,
    lemon: { r: 240, g: 193, b: 58 } as Rgb,
    amber: { r: 205, g: 143, b: 24 } as Rgb,

    // Text + UI surfaces.
    dateText: '#3f2a17',
    dateMuted: '#6b4a2e',
    handShadow: 'rgba(74, 47, 28, 0.28)',
    badgeFill: 'rgba(253, 247, 230, 0.86)',
    badgeRim: 'rgba(74, 47, 28, 0.28)',
    popoverFill: 'rgba(253, 247, 230, 0.96)',
    popoverShadow: 'rgba(74, 47, 28, 0.24)',
};

/** Relative path of the background image under `assets/`. */
const BACKGROUND_ASSET = 'screens/clock/wall.png';

/**
 * Master clock size factor: change this single value to scale the dial and
 * all of its contents (numerals, hands, date windows, top button, popover).
 * 1 = full base size; lower values make the whole clock smaller.
 */
const CLOCK_SCALE = 0.9;

// --------------------------------------------------------------------------
// Helpers
// --------------------------------------------------------------------------

/** Formats an RGB color as css rgb()/rgba(). */
function cssColor(color: Rgb, alpha: number = 1): string {
    if (alpha >= 1) {
        return `rgb(${color.r}, ${color.g}, ${color.b})`;
    }
    return `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`;
}

/** Checks whether a locale tag uses a right-to-left language. */
function isRtlLocale(locale: string): boolean {
    const language = locale.split(/[-_]/)[0].toLowerCase();
    return RTL_LANGUAGES.has(language);
}

/** Checks whether point (x, y) lies inside a rectangle. */
function pointInRect(x: number, y: number, rect: Rect): boolean {
    return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

/** Adds a rounded-rectangle path to the current context path. */
function roundedRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
): void {
    const rad = Math.min(radius, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.arcTo(x + w, y, x + w, y + rad, rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
    ctx.lineTo(x + rad, y + h);
    ctx.arcTo(x, y + h, x, y + h - rad, rad);
    ctx.lineTo(x, y + rad);
    ctx.arcTo(x, y, x + rad, y, rad);
    ctx.closePath();
}

// --------------------------------------------------------------------------
// ClockScreen
// --------------------------------------------------------------------------

/**
 * ClockScreen — a warm, localized analog clock over a soft floral background.
 */
export class ClockScreen extends BaseScreen {
    /** Cached geometry for the current canvas size. */
    private layout: ClockLayout | null = null;

    /** Offscreen canvas holding the static backdrop + dial artwork. */
    private staticLayer: HTMLCanvasElement | null = null;

    /** Loaded floral background image (null until loaded or on failure). */
    private backgroundImg: HTMLImageElement | null = null;

    /** True once disposed — guards the async background load. */
    private disposed: boolean = false;

    /** Cached formatter for the localized month name. */
    private _monthFormat: Intl.DateTimeFormat | null = null;

    /** Cached formatter for the localized day number. */
    private _dayFormat: Intl.DateTimeFormat | null = null;

    /** Active locale tag (used for locale-aware uppercase month text). */
    private _locale: string = 'en-US';

    /** Locale-aware number formatter for the elapsed timer. */
    private _numberFormat: Intl.NumberFormat | null = null;

    /** Whether the active locale lays out text right-to-left. */
    private _isRtl: boolean = false;

    /** Day-key cache for formatted date strings (avoids per-frame Intl cost). */
    private _formattedDayKey: string = '';

    /** Cached month text (uppercased) for the current day. */
    private _monthText: string = '';

    /** Cached day number text for the current day. */
    private _dayText: string = '';

    /** Timestamp (ms) when the VS Code session started. */
    private _sessionStartedAt: number = 0;

    /** Last rendered elapsed seconds (cache key). */
    private _elapsedSeconds: number = -1;

    /** Cached elapsed text (HH:MM:SS). */
    private _elapsedText: string = '00:00:00';

    /** Whether the working-time popover is open. */
    private _showSession: boolean = false;

    /** Hit-test rect of the top working-time button (set during render). */
    private _sessionButtonRect: Rect | null = null;

    /** Hit-test rect of the open popover (set during render). */
    private _sessionPopoverRect: Rect | null = null;

    /** Whether canvas pointer listeners are attached. */
    private _listenersAttached: boolean = false;

    constructor(canvas: HTMLCanvasElement, config: ScreenConfig) {
        super(canvas, config);
    }

    /**
     * Starts the loop immediately using the fallback background, then loads
     * the optional wall image and repaints the static layer once it arrives.
     */
    start(): void {
        this.disposed = false;
        super.start();
        void this._loadBackgroundImage();
    }

    /** Loads the background pattern via an Image element. */
    private _loadBackgroundImage(): Promise<void> {
        const base = (window as any).__ASSETS_BASE_URI__ || '';
        const url = `${String(base).replace(/\/+$/, '')}/${BACKGROUND_ASSET}`;
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                if (!this.disposed) {
                    this.backgroundImg = img;
                    this._rebuildStaticLayer();
                }
                resolve();
            };
            img.onerror = () => resolve();
            img.src = url;
        });
    }

    /** One-time setup: formatters, session start, listeners, static artwork. */
    init(): void {
        this._buildDateFormatters();
        this._readSessionStart();
        this._attachListeners();
        this._rebuildStaticLayer();
    }

    /** Attaches canvas click/hover listeners for the working-time button. */
    private _attachListeners(): void {
        if (this._listenersAttached) {
            return;
        }
        this._listenersAttached = true;
        this.canvas.addEventListener('click', this._onCanvasClick);
        this.canvas.addEventListener('mousemove', this._onCanvasMouseMove);
        this.canvas.addEventListener('mouseleave', this._onCanvasMouseLeave);
    }

    /** Removes the canvas pointer listeners. */
    private _detachListeners(): void {
        if (!this._listenersAttached) {
            return;
        }
        this._listenersAttached = false;
        this.canvas.removeEventListener('click', this._onCanvasClick);
        this.canvas.removeEventListener('mousemove', this._onCanvasMouseMove);
        this.canvas.removeEventListener('mouseleave', this._onCanvasMouseLeave);
        this.canvas.style.cursor = '';
    }

    /** Maps a mouse event to canvas coordinate space. */
    private _eventPoint(event: MouseEvent): { x: number; y: number } {
        const rect = this.canvas.getBoundingClientRect();
        const scaleX = rect.width > 0 ? this.canvas.width / rect.width : 1;
        const scaleY = rect.height > 0 ? this.canvas.height / rect.height : 1;
        return {
            x: (event.clientX - rect.left) * scaleX,
            y: (event.clientY - rect.top) * scaleY,
        };
    }

    /** Handles clicks: toggle the popover from the button, close outside. */
    private readonly _onCanvasClick = (event: MouseEvent): void => {
        const { x, y } = this._eventPoint(event);
        if (this._sessionButtonRect && pointInRect(x, y, this._sessionButtonRect)) {
            this._showSession = !this._showSession;
            return;
        }
        if (this._showSession) {
            const popover = this._sessionPopoverRect;
            if (!popover || !pointInRect(x, y, popover)) {
                this._showSession = false;
            }
        }
    };

    /** Shows a pointer cursor when hovering the top button. */
    private readonly _onCanvasMouseMove = (event: MouseEvent): void => {
        const { x, y } = this._eventPoint(event);
        const overButton =
            this._sessionButtonRect !== null && pointInRect(x, y, this._sessionButtonRect);
        this.canvas.style.cursor = overButton ? 'pointer' : '';
    };

    /** Resets the cursor when the pointer leaves the canvas. */
    private readonly _onCanvasMouseLeave = (): void => {
        this.canvas.style.cursor = '';
    };

    /** Reads the host-injected session start timestamp (falls back to now). */
    private _readSessionStart(): void {
        const raw = (window as any).__SESSION_STARTED_AT__;
        this._sessionStartedAt =
            typeof raw === 'number' && Number.isFinite(raw) ? raw : Date.now();
        this._elapsedSeconds = -1;
    }

    /** Builds date/number formatters from the injected clock language. */
    private _buildDateFormatters(): void {
        const raw = (window as any).__CLOCK_LANGUAGE__;
        const locale = typeof raw === 'string' && raw.trim() ? raw.trim() : 'en-US';

        try {
            this._locale = locale;
            this._monthFormat = new Intl.DateTimeFormat(locale, { month: 'short' });
            this._dayFormat = new Intl.DateTimeFormat(locale, { day: 'numeric' });
            this._numberFormat = new Intl.NumberFormat(locale, {
                minimumIntegerDigits: 2,
                useGrouping: false,
            });
            this._isRtl = isRtlLocale(locale);
        } catch {
            this._locale = 'en-US';
            this._monthFormat = new Intl.DateTimeFormat('en-US', { month: 'short' });
            this._dayFormat = new Intl.DateTimeFormat('en-US', { day: 'numeric' });
            this._numberFormat = new Intl.NumberFormat('en-US', {
                minimumIntegerDigits: 2,
                useGrouping: false,
            });
            this._isRtl = false;
        }

        // Force the cached strings to re-format on the next frame.
        this._formattedDayKey = '';
        this._elapsedSeconds = -1;
    }

    /** Computes dial geometry for the current canvas size. */
    private _computeLayout(): ClockLayout {
        const w = this.canvas.width;
        const h = this.canvas.height;
        const baseR = Math.min(w * 0.45, h * 0.44);
        const r = Math.max(28, baseR * CLOCK_SCALE);
        const cx = w / 2;
        // Derived linearly from r so CLOCK_SCALE shrinks every clock element.
        const scale = r / 105;
        const cy = Math.max(r + 12, Math.min(h * 0.5, h - r - 12));

        return { cx, cy, r, scale };
    }

    /** Rebuilds layout and bakes the static backdrop + dial layer. */
    private _rebuildStaticLayer(): void {
        const w = this.canvas.width;
        const h = this.canvas.height;
        if (w <= 0 || h <= 0) {
            this.layout = null;
            this.staticLayer = null;
            return;
        }

        const layout = this._computeLayout();
        this.layout = layout;

        const layer = document.createElement('canvas');
        layer.width = w;
        layer.height = h;
        const ctx = layer.getContext('2d');
        if (!ctx) {
            this.staticLayer = null;
            return;
        }

        this._paintBackground(ctx, w, h, layout);
        this._paintDial(ctx, layout);
        this.staticLayer = layer;
    }

    /** Paints the white base + floral pattern (or cream fallback). */
    private _paintBackground(
        ctx: CanvasRenderingContext2D,
        w: number,
        h: number,
        layout: ClockLayout,
    ): void {
        const maxR = Math.hypot(w, h);
        const glowRadius = Math.max(layout.r * 2.4, maxR * 0.62);

        if (this.backgroundImg) {
            // Draw the wall image once, scaled to cover the whole canvas.
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            const img = this.backgroundImg;
            const imgAspect = img.width / img.height;
            const canvasAspect = w / h;
            let drawW: number;
            let drawH: number;
            if (canvasAspect > imgAspect) {
                drawW = w;
                drawH = w / imgAspect;
            } else {
                drawH = h;
                drawW = h * imgAspect;
            }
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(img, (w - drawW) / 2, (h - drawH) / 2, drawW, drawH);
            return;
        }

        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, COLORS.bgTop);
        grad.addColorStop(1, COLORS.bgBottom);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        const halo = ctx.createRadialGradient(
            layout.cx,
            layout.cy,
            layout.r * 0.4,
            layout.cx,
            layout.cy,
            glowRadius,
        );
        halo.addColorStop(0, cssColor(COLORS.halo, COLORS.haloAlpha));
        halo.addColorStop(1, cssColor(COLORS.halo, 0));
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, w, h);

        const vignette = ctx.createRadialGradient(
            layout.cx,
            layout.cy,
            Math.min(w, h) * 0.35,
            layout.cx,
            layout.cy,
            maxR * 0.75,
        );
        vignette.addColorStop(0, 'rgba(74, 47, 28, 0)');
        vignette.addColorStop(1, cssColor(COLORS.ink, COLORS.vignetteAlpha));
        ctx.fillStyle = vignette;
        ctx.fillRect(0, 0, w, h);
    }

    /** Paints the cream/lemon dial face, rim, ticks, and hour numerals. */
    private _paintDial(ctx: CanvasRenderingContext2D, layout: ClockLayout): void {
        const { cx, cy, r, scale } = layout;

        ctx.save();

        // Soft brown cushion around the dial so it lifts off the pattern.
        const cushion = ctx.createRadialGradient(cx, cy, r * 0.98, cx, cy, r * 1.38);
        cushion.addColorStop(0, COLORS.dialShadow);
        cushion.addColorStop(1, 'rgba(74, 47, 28, 0)');
        ctx.fillStyle = cushion;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.38, 0, TAU);
        ctx.fill();

        // Warm cream face with a gentle radial falloff.
        const face = ctx.createRadialGradient(
            cx - r * 0.22,
            cy - r * 0.26,
            r * 0.08,
            cx,
            cy,
            r,
        );
        face.addColorStop(0, COLORS.faceCenter);
        face.addColorStop(0.62, COLORS.faceMid);
        face.addColorStop(1, COLORS.faceEdge);
        ctx.fillStyle = face;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.fill();

        // Thicker golden-brown rim + inner shadow ring.
        ctx.strokeStyle = COLORS.dialRim;
        ctx.lineWidth = Math.max(2.4, 3.2 * scale);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.stroke();

        ctx.strokeStyle = COLORS.dialRimSoft;
        ctx.lineWidth = Math.max(1, 1.2 * scale);
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.975, 0, TAU);
        ctx.stroke();

        // Inner hairline ring.
        ctx.strokeStyle = COLORS.dialHairline;
        ctx.lineWidth = Math.max(1, 1.1 * scale);
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.78, 0, TAU);
        ctx.stroke();

        // Minute + hour ticks.
        ctx.lineCap = 'round';
        for (let i = 0; i < 60; i++) {
            const angle = (i / 60) * TAU - Math.PI / 2;
            const major = i % 5 === 0;
            const inner = major ? r * 0.835 : r * 0.875;
            const outer = r * 0.935;
            ctx.strokeStyle = cssColor(COLORS.ink, major ? 0.82 : 0.3);
            ctx.lineWidth = major ? Math.max(1.5, 2 * scale) : Math.max(0.8, 1 * scale);
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
            ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
            ctx.stroke();
        }

        // Hour numerals 1..12 in classic serif.
        ctx.font = `700 ${Math.round(r * 0.16)}px ${NUMERAL_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = cssColor(COLORS.ink, 0.9);
        const numeralRadius = r * 0.655;
        for (let hour = 1; hour <= 12; hour++) {
            const angle = (hour / 12) * TAU - Math.PI / 2;
            ctx.fillText(
                String(hour),
                cx + Math.cos(angle) * numeralRadius,
                cy + Math.sin(angle) * numeralRadius + 0.5,
            );
        }

        ctx.restore();
    }

    /**
     * Per-frame logic. The clock reads the wall time directly in render(),
     * so there is no accumulated state to advance here.
     */
    update(): void {
        // Intentionally empty — timing comes from the system clock.
    }

    /** Draws a tapered, rounded clock hand rotated to the given angle. */
    private _drawTaperedHand(
        ctx: CanvasRenderingContext2D,
        layout: ClockLayout,
        angle: number,
        length: number,
        halfWidth: number,
        tailLength: number,
        color: Rgb,
    ): void {
        const { cx, cy, r } = layout;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.fillStyle = cssColor(color);
        ctx.strokeStyle = cssColor(color);
        ctx.lineWidth = Math.max(1, r * 0.012);
        ctx.lineJoin = 'round';
        ctx.shadowColor = COLORS.handShadow;
        ctx.shadowBlur = Math.max(4, r * 0.055);
        ctx.shadowOffsetY = Math.max(1, r * 0.012);

        ctx.beginPath();
        ctx.moveTo(0, tailLength);
        ctx.lineTo(-halfWidth, -length * 0.12);
        ctx.lineTo(0, -length);
        ctx.lineTo(halfWidth, -length * 0.12);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    /** Draws the hour/minute hands, the slim second hand, and the center hub. */
    private _drawClockHands(ctx: CanvasRenderingContext2D, layout: ClockLayout, now: Date): void {
        const { cx, cy, r } = layout;
        const ms = now.getMilliseconds();
        const seconds = now.getSeconds() + ms / 1000;
        const minutes = now.getMinutes() + seconds / 60;
        const hours = (now.getHours() % 12) + minutes / 60;
        const secAngle = (seconds / 60) * TAU;
        const minAngle = (minutes / 60) * TAU;
        const hourAngle = (hours / 12) * TAU;

        // Hour and minute hands (deep espresso brown).
        this._drawTaperedHand(
            ctx,
            layout,
            hourAngle,
            r * 0.44,
            r * 0.042,
            r * 0.06,
            COLORS.ink,
        );
        this._drawTaperedHand(
            ctx,
            layout,
            minAngle,
            r * 0.63,
            r * 0.029,
            r * 0.085,
            COLORS.ink,
        );

        // Sleek tapered amber second hand (no tip/tail dots).
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(secAngle);
        const w = Math.max(1.1, r * 0.012);
        ctx.fillStyle = cssColor(COLORS.amber);
        ctx.strokeStyle = cssColor(COLORS.amber);
        ctx.lineWidth = Math.max(0.8, r * 0.006);
        ctx.lineJoin = 'round';
        ctx.shadowColor = COLORS.handShadow;
        ctx.shadowBlur = Math.max(3, r * 0.04);
        ctx.shadowOffsetY = Math.max(1, r * 0.008);
        ctx.beginPath();
        ctx.moveTo(0, r * 0.17);
        ctx.lineTo(-w * 0.5, 0);
        ctx.lineTo(-w, -r * 0.09);
        ctx.lineTo(-w * 0.35, -r * 0.72);
        ctx.lineTo(0, -r * 0.82);
        ctx.lineTo(w * 0.35, -r * 0.72);
        ctx.lineTo(w, -r * 0.09);
        ctx.lineTo(w * 0.5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // Center hub: brown cap with a lemon center.
        ctx.save();
        ctx.fillStyle = cssColor(COLORS.ink);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(3, r * 0.055), 0, TAU);
        ctx.fill();
        ctx.fillStyle = cssColor(COLORS.lemon);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(1.4, r * 0.023), 0, TAU);
        ctx.fill();
        ctx.restore();
    }

    /** Refreshes the cached month/day text when the day changes. */
    private _updateDateText(now: Date): void {
        const key = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
        if (key === this._formattedDayKey) {
            return;
        }
        this._formattedDayKey = key;
        const month = this._monthFormat?.format(now) ?? '';
        this._monthText = month.toLocaleUpperCase(this._locale);
        this._dayText = this._dayFormat?.format(now) ?? '';
    }

    /**
     * Draws a Seiko-style twin date window inside the dial near the bottom:
     * two small inset apertures in a golden frame (month on the left, day on
     * the right) so RTL locales read day→month naturally.
     */
    private _drawDate(ctx: CanvasRenderingContext2D, layout: ClockLayout, now: Date): void {
        this._updateDateText(now);
        if (!this._monthText && !this._dayText) {
            return;
        }
        const { cx, cy, r, scale } = layout;
        const fontSize = Math.max(8.5, r * 0.088);
        const winH = Math.round(fontSize + 7 * scale);
        const dateCenterY = cy + r * 0.37;
        const padTextX = Math.max(4, 5 * scale);

        ctx.save();
        ctx.font = `700 ${Math.round(fontSize)}px ${TEXT_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.direction = this._isRtl ? 'rtl' : 'ltr';

        const monthW = Math.max(
            Math.round(fontSize * 1.9),
            Math.ceil(ctx.measureText(this._monthText).width) + padTextX * 2,
        );
        const dayW = Math.max(
            Math.round(fontSize * 1.55),
            Math.ceil(ctx.measureText(this._dayText).width) + padTextX * 2,
        );
        const gap = Math.max(2, 2.5 * scale);
        const totalW = monthW + gap + dayW;
        const left = cx - totalW / 2;
        const top = dateCenterY - winH / 2;

        // Two separate milky-white apertures (no outer frame).
        const drawWindow = (x: number, w: number, text: string): void => {
            roundedRectPath(ctx, x, top, w, winH, Math.max(2, r * 0.016));
            ctx.fillStyle = 'rgba(255, 252, 244, 0.97)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(74, 47, 28, 0.32)';
            ctx.lineWidth = Math.max(0.9, 1 * scale);
            ctx.stroke();

            ctx.fillStyle = cssColor(COLORS.ink, 0.92);
            ctx.fillText(text, x + w / 2, top + winH / 2 + 0.5, w - 2 * scale);
        };

        drawWindow(left, monthW, this._monthText);
        drawWindow(left + monthW + gap, dayW, this._dayText);
        ctx.restore();
    }

    /** Refreshes the cached elapsed-session text when the second changes. */
    private _updateElapsedText(nowMs: number): void {
        const totalSeconds = Math.max(0, Math.floor((nowMs - this._sessionStartedAt) / 1000));
        if (totalSeconds === this._elapsedSeconds) {
            return;
        }
        this._elapsedSeconds = totalSeconds;
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        const fmt = (n: number): string =>
            this._numberFormat ? this._numberFormat.format(n) : String(n).padStart(2, '0');
        this._elapsedText = `${fmt(hours)}:${fmt(minutes)}:${fmt(seconds)}`;
    }

    /** Draws the small mini-clock icon used in the top button. */
    private _drawClockIcon(
        ctx: CanvasRenderingContext2D,
        x: number,
        y: number,
        radius: number,
        scale: number,
    ): void {
        ctx.save();
        ctx.strokeStyle = cssColor(COLORS.amber);
        ctx.lineWidth = Math.max(1.1, 1.3 * scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, TAU);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, y - radius * 0.5);
        ctx.lineTo(x, y);
        ctx.lineTo(x + radius * 0.42, y + radius * 0.18);
        ctx.stroke();
        ctx.restore();
    }

    /** Draws the floating top-left working-time button and its popover box. */
    private _drawSessionUi(
        ctx: CanvasRenderingContext2D,
        layout: ClockLayout,
        nowMs: number,
    ): void {
        this._updateElapsedText(nowMs);
        const { scale } = layout;

        const timeFont = `700 ${Math.round(22 * scale)}px ${TEXT_FONT}`;
        const iconR = Math.max(4.5, 5.5 * scale);

        // ---- Icon-only button metrics ---------------------------------------
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const btnSize = Math.max(26, 30 * scale);
        const cornerMargin = Math.max(10, 12 * scale);
        const btnX = cornerMargin;
        const btnY = cornerMargin;
        const btnW = btnSize;
        const btnH = btnSize;
        const btnCenterX = btnX + btnW / 2;
        const btnMidY = btnY + btnH / 2;
        this._sessionButtonRect = { x: btnX, y: btnY, w: btnW, h: btnH };

        // Round button.
        roundedRectPath(ctx, btnX, btnY, btnW, btnH, btnH / 2);
        ctx.fillStyle = COLORS.badgeFill;
        ctx.shadowColor = COLORS.popoverShadow;
        ctx.shadowBlur = 6 * scale;
        ctx.shadowOffsetY = 2 * scale;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.strokeStyle = COLORS.badgeRim;
        ctx.lineWidth = 1;
        ctx.stroke();

        this._drawClockIcon(ctx, btnCenterX, btnMidY, iconR, scale);

        // ---- Popover box ----------------------------------------------------
        if (!this._showSession) {
            this._sessionPopoverRect = null;
            ctx.restore();
            return;
        }

        ctx.font = timeFont;
        const timeW = ctx.measureText(this._elapsedText).width;
        const boxW = Math.max(Math.max(118 * scale, btnW), timeW + 32 * scale);
        const boxH = Math.max(38, 40 * scale);
        const margin = 8;
        const boxX = Math.min(
            Math.max(margin, btnX + btnW / 2 - boxW / 2),
            this.canvas.width - boxW - margin,
        );
        const boxCenterX = boxX + boxW / 2;
        const boxY = btnY + btnH + Math.max(8, 10 * scale);
        this._sessionPopoverRect = { x: boxX, y: boxY, w: boxW, h: boxH };

        roundedRectPath(ctx, boxX, boxY, boxW, boxH, 12 * scale);
        ctx.fillStyle = COLORS.popoverFill;
        ctx.shadowColor = COLORS.popoverShadow;
        ctx.shadowBlur = 12 * scale;
        ctx.shadowOffsetY = 4 * scale;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.strokeStyle = COLORS.badgeRim;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.direction = 'ltr';
        ctx.font = timeFont;
        ctx.fillStyle = COLORS.dateText;
        ctx.fillText(this._elapsedText, boxCenterX, boxY + boxH / 2 + 0.5);

        ctx.restore();
    }

    /** Per-frame drawing: static layer, then live hands, date, and top button. */
    render(): void {
        const ctx = this.ctx;
        const layout = this.layout;
        if (!layout) {
            return;
        }

        if (this.staticLayer) {
            ctx.drawImage(this.staticLayer, 0, 0);
        } else {
            ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        }

        const now = new Date();
        this._drawDate(ctx, layout, now);
        this._drawClockHands(ctx, layout, now);
        this._drawSessionUi(ctx, layout, now.getTime());

        // Reset state so subsequent frames start clean.
        ctx.globalAlpha = 1;
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.shadowColor = 'transparent';
    }

    /** Resizes the canvas and rebuilds the static layer for the new bounds. */
    resize(width: number, height: number): void {
        if (this.disposed) {
            return;
        }
        this.canvas.width = width;
        this.canvas.height = height;
        this._rebuildStaticLayer();
    }

    /** Stops the loop, removes listeners, and clears all scene state. */
    dispose(): void {
        this.disposed = true;
        this._detachListeners();
        this.stop();
        this.layout = null;
        this.staticLayer = null;
        this.backgroundImg = null;
        this._monthFormat = null;
        this._dayFormat = null;
        this._numberFormat = null;
        this._formattedDayKey = '';
        this._monthText = '';
        this._dayText = '';
        this._elapsedSeconds = -1;
        this._elapsedText = '00:00:00';
        this._showSession = false;
        this._sessionButtonRect = null;
        this._sessionPopoverRect = null;
    }
}
