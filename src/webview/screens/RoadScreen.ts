/**
 * RoadScreen.ts
 * ---------------------------------------------------------------------------
 * A pure Canvas2D scene featuring:
 *   1. A landscape highway background (`assets/screens/road/background.jpg`)
 *   2. Up to two active cartoon vehicles at a time, drawn from all 29
 *      extracted sprites (`assets/screens/road/car-1..29.png`)
 *
 * The background is scaled to COVER the canvas (aspect ratio preserved,
 * centered and cropped on the overflowing axis) so the road always spans
 * the full width at the bottom, whether the view is narrow (Explorer
 * sidebar) or wide (standalone test page).
 *
 * Traffic is calm: at most `MAX_ACTIVE_CARS` (2) cars are on the road at
 * once, one per lane, so they can never collide. Each car enters from
 * off-screen, drives across, and leaves. A shuffled deck cycles through all
 * 29 sprites without repeats until every car has appeared.
 *
 * Natural motion:
 *   - Wheel overlays (tire + hub + rotating spokes) rotate by
 *     `angle = distance / radius`, matching the exact rolling speed.
 *   - Speed is gently modulated around each car's base speed by a slow
 *     sine wave, and both cars ease off the throttle when they pass close
 *     to each other.
 *   - A subtle vertical suspension bob and a soft ground shadow make the
 *     cars feel planted on the road.
 *   - Small dust puffs kick up behind the rear wheels and tiny exhaust
 *     smoke puffs rise from the back of each car.
 *
 * Timing rules (per AGENTS.md):
 *   - No setTimeout / setInterval. Movement, spawning, and particles are
 *     driven from the rAF loop's `update(deltaTime)`.
 *   - Per-frame delta is clamped to 250ms so a huge frame right after
 *     restoring the window can't teleport cars.
 *   - Async `start()` guards against `dispose()`.
 * ---------------------------------------------------------------------------
 */

import { BaseScreen, ScreenConfig } from './BaseScreen';

/**
 * Builds a fully-qualified asset URL from a path relative to `assets/`.
 * Falls back to a relative path if `__ASSETS_BASE_URI__` is not available.
 *
 * @param relativePath - e.g. 'screens/road/background.jpg'
 * @returns the absolute webview URL for the asset
 */
function assetsUrl(relativePath: string): string {
    const base = (window as any).__ASSETS_BASE_URI__ || '';
    return `${base.replace(/\/+$/, '')}/${relativePath}`;
}

// --------------------------------------------------------------------------
// Constants
// --------------------------------------------------------------------------

/** Background image filename (relative to `assets/`). */
const BACKGROUND_FILE = 'screens/road/background.jpg';

/** Natural dimensions of the shipped background image (px). */
const BACKGROUND_WIDTH = 1920;
const BACKGROUND_HEIGHT = 480;

/** Number of car sprites available after removing the excavator. */
const CAR_COUNT = 29;

/** Paths of all car sprites, in `car-1..car-29` order. */
const CAR_FILES: readonly string[] = Array.from(
    { length: CAR_COUNT },
    (_, index) => `screens/road/car-${index + 1}.png`,
);

/** Maximum number of cars active on the road at the same time. */
const MAX_ACTIVE_CARS = 2;

/** Min delay (ms) before spawning the next car while a slot is free. */
const SPAWN_DELAY_MIN = 1600;

/** Max delay (ms) before spawning the next car while a slot is free. */
const SPAWN_DELAY_MAX = 3800;

/** Delay (ms) before the second car spawns at scene start. */
const INITIAL_SPAWN_DELAY = 900;

/** Initial screen-entry progress (0..1) of the very first car. */
const INITIAL_CAR_PROGRESS = 0.16;

/** Extra horizontal margin (background px) before a car is fully off-screen. */
const TRACK_HALF_WIDTH_BG = 100;

/** Amplitude of the slow natural speed variation (±9% of base speed). */
const SPEED_VARIATION_AMPLITUDE = 0.09;

/** Min period (ms) of a car's speed-variation wave. */
const SPEED_VARIATION_PERIOD_MIN = 4200;

/** Max period (ms) of a car's speed-variation wave. */
const SPEED_VARIATION_PERIOD_MAX = 7800;

/** Horizontal distance (background px) within which cars slow for each other. */
const MEET_DISTANCE_BG = 150;

/** Slowest speed multiplier when two cars are passing very close. */
const MEET_SLOW_FACTOR = 0.55;

/** Time constant (ms) used to smoothly ease speed changes. */
const SPEED_RESPONSE_MS = 340;

/** Interval (ms) between rear-wheel dust puffs while moving. */
const DUST_EMIT_INTERVAL = 110;

/** Min delay (ms) between exhaust smoke puffs. */
const SMOKE_INTERVAL_MIN = 260;

/** Max delay (ms) between exhaust smoke puffs. */
const SMOKE_INTERVAL_MAX = 520;

/** Hard cap on simultaneous dust/smoke particles. */
const MAX_PARTICLES = 90;

/** Wheel overlay colors (matching the flat-icon sprites). */
const WHEEL_TIRE_COLOR = '#404858';
const WHEEL_HUB_COLOR = '#ecedf2';
const WHEEL_SPOKE_COLOR = '#404858';

/** Road edge / divider positions used by the fallback background. */
const FALLBACK_HORIZON_Y = 308;
const FALLBACK_ROAD_TOP_Y = 362;
const FALLBACK_ROAD_BOTTOM_Y = 441;
const FALLBACK_DIVIDER_Y = 391.5;

/** Fallback colors used while the background is loading or unavailable. */
const FALLBACK_SKY_TOP = '#4aa3df';
const FALLBACK_SKY_BOTTOM = '#a9d9f5';
const FALLBACK_GRASS = '#9ad27a';
const FALLBACK_ASPHALT = '#4f6b7b';
const FALLBACK_ROAD_LINE = '#f4f7f8';

// --------------------------------------------------------------------------
// Types
// --------------------------------------------------------------------------

/** The two lanes of the road. */
type Lane = 'upper' | 'lower';

/** Static configuration of one lane. */
interface LaneConfig {
    /** 1 = faces/moves right, -1 = faces/moves left (sprite is flipped). */
    direction: 1 | -1;
    /** Road ground line (wheel contact) in background pixels. */
    groundY: number;
    /** Uniform sprite-pixel to background-pixel scale shared by all cars. */
    spriteScale: number;
    /** Speed in background pixels per millisecond (scaled with the view). */
    speedBgPxPerMs: number;
}

/**
 * Per-lane road geometry. Every car in a lane uses the SAME `spriteScale`,
 * so relative vehicle sizes match the original icon set (compact cars stay
 * low, buses and trucks stay tall) instead of being stretched to one height.
 */
const LANES: Record<Lane, LaneConfig> = {
    upper: {
        direction: -1,
        groundY: 389.5,
        spriteScale: 0.21,
        speedBgPxPerMs: 0.06,
    },
    lower: {
        direction: 1,
        groundY: 433,
        spriteScale: 0.315,
        speedBgPxPerMs: 0.075,
    },
};

/** A wheel location/radius measured from a car sprite (sprite pixels). */
interface WheelSpec {
    /** Wheel center X in sprite pixels. */
    x: number;
    /** Wheel center Y in sprite pixels. */
    y: number;
    /** Outer tire radius in sprite pixels. */
    r: number;
    /** Light hub radius in sprite pixels. */
    hub: number;
}

/**
 * Wheel metadata for every car sprite, indexed by `car-N.png` position.
 * Measured from the asset alpha/color data.
 */
const CAR_WHEEL_SPECS: readonly (readonly WheelSpec[])[] = [
    [{ x: 25, y: 39.5, r: 14, hub: 4.5 }, { x: 110, y: 39.5, r: 14, hub: 4.5 }],
    [{ x: 23.5, y: 53.5, r: 14, hub: 4 }, { x: 112.5, y: 53.5, r: 14, hub: 4 }],
    [{ x: 23, y: 54.5, r: 14, hub: 4.5 }, { x: 112.5, y: 54.5, r: 14, hub: 4 }],
    [{ x: 22.5, y: 67.5, r: 13, hub: 4 }, { x: 107.5, y: 67.5, r: 13, hub: 4 }],
    [{ x: 23, y: 53.5, r: 14, hub: 4.5 }, { x: 112.5, y: 53.5, r: 14, hub: 4 }],
    [{ x: 23.5, y: 53.5, r: 14, hub: 4 }, { x: 113, y: 53.5, r: 14, hub: 4.5 }],
    [{ x: 23.5, y: 63, r: 13.5, hub: 4.5 }, { x: 108.5, y: 63.5, r: 13, hub: 4 }],
    [{ x: 24.5, y: 51.5, r: 14, hub: 4 }, { x: 114, y: 51.5, r: 14, hub: 4.5 }],
    [{ x: 22.5, y: 53.5, r: 14, hub: 4 }, { x: 111.5, y: 53.5, r: 14, hub: 4 }],
    [{ x: 23.5, y: 62, r: 13.5, hub: 4.5 }, { x: 108.5, y: 62, r: 13.5, hub: 4.5 }],
    [{ x: 26.5, y: 79.5, r: 14, hub: 4 }, { x: 111, y: 79.5, r: 14, hub: 4.5 }],
    [{ x: 33.5, y: 72, r: 13.5, hub: 4.5 }, { x: 113.5, y: 72, r: 13.5, hub: 4.5 }],
    [{ x: 18, y: 74.5, r: 13, hub: 4.5 }, { x: 107.5, y: 74.5, r: 13, hub: 4 }],
    [{ x: 27, y: 71.5, r: 20, hub: 9 }, { x: 101, y: 71.5, r: 20, hub: 9 }],
    [{ x: 23, y: 55, r: 13.5, hub: 4.5 }, { x: 112.5, y: 55, r: 13.5, hub: 4.5 }],
    [{ x: 24.5, y: 56.5, r: 13, hub: 4 }, { x: 107.5, y: 56.5, r: 13, hub: 4 }],
    [{ x: 24.5, y: 85.5, r: 14, hub: 4 }, { x: 51, y: 85.5, r: 14, hub: 4.5 }, { x: 113.5, y: 85.5, r: 14, hub: 4 }],
    [{ x: 23.5, y: 112, r: 13.5, hub: 4.5 }, { x: 113, y: 112, r: 13.5, hub: 4.5 }],
    [{ x: 23.5, y: 87, r: 13.5, hub: 4.5 }, { x: 112.5, y: 86.5, r: 14, hub: 4 }],
    [{ x: 22, y: 86.5, r: 13, hub: 4.5 }, { x: 111.5, y: 86.5, r: 13, hub: 4 }],
    [{ x: 26, y: 77.5, r: 14, hub: 4.5 }, { x: 101.5, y: 78, r: 13.5, hub: 4.5 }],
    [{ x: 20.5, y: 109.5, r: 9, hub: 2 }, { x: 42.5, y: 109.5, r: 9, hub: 2 }, { x: 85.5, y: 109.5, r: 9, hub: 2 }, { x: 121, y: 109.5, r: 9, hub: 2 }],
    [{ x: 22.5, y: 83, r: 13.5, hub: 4.5 }, { x: 111.5, y: 83, r: 13.5, hub: 4.5 }],
    [{ x: 34, y: 86.5, r: 13, hub: 4.5 }, { x: 114.5, y: 86.5, r: 14, hub: 4 }],
    [{ x: 22.5, y: 78.5, r: 14, hub: 4 }, { x: 107.5, y: 78.5, r: 14, hub: 4 }],
    [{ x: 23.5, y: 64, r: 13.5, hub: 4.5 }, { x: 112.5, y: 64, r: 13.5, hub: 4.5 }],
    [{ x: 23.5, y: 69.5, r: 14, hub: 4 }, { x: 113, y: 69.5, r: 14, hub: 4.5 }],
    [{ x: 32, y: 68, r: 22.5, hub: 8.5 }, { x: 103.5, y: 68, r: 22.5, hub: 9 }],
    [{ x: 18, y: 77.5, r: 18, hub: 11 }, { x: 121, y: 77.5, r: 18, hub: 11 }],
];

/** A loaded car image paired with its wheel metadata. */
interface LoadedCar {
    img: HTMLImageElement;
    wheels: readonly WheelSpec[];
}

/** Runtime state for one moving car. */
interface CarState {
    img: HTMLImageElement;
    lane: Lane;
    direction: 1 | -1;
    /** Progress (0..1) along the lane track. */
    progress: number;
    /** Base speed in background pixels per millisecond. */
    speedBgPxPerMs: number;
    /** Wheel overlay metadata (sprite pixels). */
    wheels: readonly WheelSpec[];
    /** Rear-most wheels that kick up dust. */
    rearWheels: readonly WheelSpec[];
    /** Current wheel rotation angle (radians). */
    wheelAngle: number;
    /** Smoothed speed multiplier (variation + meeting slowdown). */
    speedFactor: number;
    /** Phase offset (radians) for the speed-variation wave. */
    speedPhase: number;
    /** Period (ms) of the speed-variation wave. */
    speedPeriod: number;
    /** Accumulated ms toward the next dust puff. */
    dustTimer: number;
    /** Accumulated ms toward the next smoke puff. */
    smokeTimer: number;
    /** Current random delay (ms) until the next smoke puff. */
    nextSmokeIn: number;
    /** Phase offset (radians) for the subtle suspension bob. */
    bobPhase: number;
}

/** A short-lived dust or exhaust-smoke puff. */
interface Particle {
    kind: 'dust' | 'smoke';
    x: number;
    y: number;
    /** Velocity (px/ms). */
    vx: number;
    vy: number;
    /** Current radius (px). */
    radius: number;
    /** Radius growth rate (px/ms). */
    growth: number;
    /** Elapsed lifetime (ms). */
    age: number;
    /** Total lifetime (ms). */
    life: number;
    /** Peak opacity at birth. */
    maxAlpha: number;
}

/** On-screen position and size of one car for the current frame. */
interface CarPose {
    centerX: number;
    centerY: number;
    width: number;
    height: number;
    /** Sprite-pixel to screen-pixel scale. */
    spriteScale: number;
}

/** Computed background placement for the current canvas size. */
interface SceneLayout {
    scale: number;
    offsetX: number;
    offsetY: number;
    drawW: number;
    drawH: number;
}

// --------------------------------------------------------------------------
// RoadScreen
// --------------------------------------------------------------------------

/**
 * RoadScreen — a Canvas2D scene showing a calm highway with at most two
 * active vehicles (drawn from all 29 extracted sprites), rolling wheels,
 * speed variation, passing slowdowns, dust, and exhaust smoke.
 */
export class RoadScreen extends BaseScreen {
    /** True once `dispose()` has been called — guards async `start()`. */
    private disposed: boolean = false;

    /** Loaded, valid car assets with their wheel specs. */
    private loadedCars: LoadedCar[] = [];

    /** Loaded road background (null while loading or if loading failed). */
    private backgroundImg: HTMLImageElement | null = null;

    /** Currently active car instances (at most `MAX_ACTIVE_CARS`). */
    private cars: CarState[] = [];

    /** Indices into `loadedCars` for the current no-repeat shuffle cycle. */
    private carDeck: number[] = [];

    /** Active dust/smoke particles. */
    private particles: Particle[] = [];

    /** Accumulated scene time (ms) driving speed waves and suspension bob. */
    private time: number = 0;

    /** Accumulated ms since the last spawn attempt. */
    private spawnTimer: number = 0;

    /** Random delay (ms) until the next spawn attempt. */
    private spawnDelay: number = SPAWN_DELAY_MAX;

    /** True once assets are loaded and the scene is ready to animate. */
    private ready: boolean = false;

    constructor(canvas: HTMLCanvasElement, config: ScreenConfig) {
        super(canvas, config);
    }

    /**
     * Loads the background and car assets, then starts the animation loop.
     */
    async start(): Promise<void> {
        this.disposed = false;
        await this._loadAssets();
        if (this.disposed) {
            return;
        }
        super.start();
    }

    /**
     * Loads the road background and all 29 car sprites.
     * A car is skipped if its image fails to load.
     */
    private async _loadAssets(): Promise<void> {
        try {
            this.backgroundImg = await this._loadImage(BACKGROUND_FILE);
        } catch (err) {
            console.error('[Road] Failed to load background.jpg', err);
        }
        if (this.disposed) {
            return;
        }

        const loaded: LoadedCar[] = [];
        for (let index = 0; index < CAR_FILES.length; index++) {
            try {
                const img = await this._loadImage(CAR_FILES[index]);
                loaded.push({ img, wheels: CAR_WHEEL_SPECS[index] ?? [] });
            } catch (err) {
                console.error(`[Road] Failed to load ${CAR_FILES[index]}`, err);
            }
            if (this.disposed) {
                return;
            }
        }

        this.loadedCars = loaded;
        this.ready = loaded.length > 0;
        console.log(`[Road] Loaded ${loaded.length} car sprites`);
    }

    /**
     * Loads an image via an HTMLImageElement and resolves once it has
     * finished loading.
     *
     * @param relativePath - path relative to `assets/`
     * @returns a Promise resolving to the loaded image
     */
    private _loadImage(relativePath: string): Promise<HTMLImageElement> {
        const url = assetsUrl(relativePath);
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('Failed to load: ' + url));
            img.src = url;
        });
    }

    /**
     * Takes the next car from the shuffled no-repeat deck.
     *
     * @returns the chosen loaded car, or null if no cars are available
     */
    private _takeNextCar(): LoadedCar | null {
        if (this.loadedCars.length === 0) {
            return null;
        }
        if (this.carDeck.length === 0) {
            this.carDeck = this.loadedCars.map((_, index) => index);
            for (let i = this.carDeck.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [this.carDeck[i], this.carDeck[j]] = [this.carDeck[j], this.carDeck[i]];
            }
        }
        const index = this.carDeck.pop();
        return index === undefined ? null : this.loadedCars[index];
    }

    /**
     * Picks the rear-most wheels (including close dual rear axles) that
     * should emit dust.
     *
     * @param wheels - all wheels of the car
     * @returns wheels sorted from rear to front, limited to the rear pair
     */
    private _pickRearWheels(wheels: readonly WheelSpec[]): readonly WheelSpec[] {
        const sorted = [...wheels].sort((a, b) => a.x - b.x);
        const rear: WheelSpec[] = [];
        if (sorted.length === 0) {
            return rear;
        }
        rear.push(sorted[0]);
        if (sorted.length > 1 && sorted[1].x - sorted[0].x <= 44) {
            rear.push(sorted[1]);
        }
        return rear;
    }

    /**
     * Spawns a new car in a free lane, if possible.
     *
     * @param initialProgress - starting progress along the lane track (0..1)
     * @returns true when a car was spawned
     */
    private _spawnCar(initialProgress: number): boolean {
        if (!this.ready || this.loadedCars.length === 0) {
            return false;
        }
        if (this.cars.length >= MAX_ACTIVE_CARS) {
            return false;
        }

        const freeLanes: Lane[] = [];
        for (const lane of ['upper', 'lower'] as const) {
            if (!this.cars.some((car) => car.lane === lane)) {
                freeLanes.push(lane);
            }
        }
        if (freeLanes.length === 0) {
            return false;
        }

        const lane = freeLanes[Math.floor(Math.random() * freeLanes.length)];
        const loaded = this._takeNextCar();
        if (!loaded) {
            return false;
        }
        const config = LANES[lane];
        this.cars.push({
            img: loaded.img,
            lane,
            direction: config.direction,
            progress: initialProgress,
            speedBgPxPerMs: config.speedBgPxPerMs,
            wheels: loaded.wheels,
            rearWheels: this._pickRearWheels(loaded.wheels),
            wheelAngle: 0,
            speedFactor: 1,
            speedPhase: Math.random() * Math.PI * 2,
            speedPeriod:
                SPEED_VARIATION_PERIOD_MIN +
                Math.random() * (SPEED_VARIATION_PERIOD_MAX - SPEED_VARIATION_PERIOD_MIN),
            dustTimer: Math.random() * DUST_EMIT_INTERVAL,
            smokeTimer: 0,
            nextSmokeIn: SMOKE_INTERVAL_MIN + Math.random() * (SMOKE_INTERVAL_MAX - SMOKE_INTERVAL_MIN),
            bobPhase: Math.random() * Math.PI * 2,
        });
        return true;
    }

    /**
     * Computes the background cover-fit layout for the given canvas size.
     *
     * @param width - canvas width in px
     * @param height - canvas height in px
     * @returns scale, centering offsets, and drawn background size
     */
    private _getLayout(width: number, height: number): SceneLayout {
        const bgW = this.backgroundImg?.naturalWidth || BACKGROUND_WIDTH;
        const bgH = this.backgroundImg?.naturalHeight || BACKGROUND_HEIGHT;
        const scale = Math.max(width / bgW, height / bgH);
        const drawW = bgW * scale;
        const drawH = bgH * scale;
        return {
            scale,
            offsetX: (width - drawW) / 2,
            offsetY: (height - drawH) / 2,
            drawW,
            drawH,
        };
    }

    /**
     * Computes the track length (px) a car travels from entry to exit.
     *
     * @param layout  - current background layout
     * @param canvasW - canvas width in px
     * @returns track length in px
     */
    private _getTravel(layout: SceneLayout, canvasW: number): number {
        return canvasW + TRACK_HALF_WIDTH_BG * 2 * layout.scale;
    }

    /**
     * Computes the on-screen draw size of a car for the current layout.
     *
     * @param car    - the car whose sprite aspect ratio is used
     * @param layout - current background layout
     * @returns draw width/height in px
     */
    private _getCarDrawSize(car: CarState, layout: SceneLayout): { width: number; height: number } {
        const scale = LANES[car.lane].spriteScale * layout.scale;
        return {
            width: car.img.naturalWidth * scale,
            height: car.img.naturalHeight * scale,
        };
    }

    /**
     * Computes the on-screen pose (center + size) of a car.
     *
     * @param car     - car to measure
     * @param layout  - current background layout
     * @param travel  - track length in px
     * @param canvasW - canvas width in px
     * @returns pose in screen coordinates
     */
    private _getCarPose(
        car: CarState,
        layout: SceneLayout,
        travel: number,
        canvasW: number,
    ): CarPose {
        const size = this._getCarDrawSize(car, layout);
        const trackHalf = TRACK_HALF_WIDTH_BG * layout.scale;
        const centerX = car.direction === 1
            ? -trackHalf + car.progress * travel
            : canvasW + trackHalf - car.progress * travel;
        const groundY = layout.offsetY + (LANES[car.lane].groundY / BACKGROUND_HEIGHT) * layout.drawH;
        const centerY = groundY - size.height / 2;
        return {
            centerX,
            centerY,
            width: size.width,
            height: size.height,
            spriteScale: size.width / car.img.naturalWidth,
        };
    }

    /**
     * Converts a wheel's sprite coordinates into screen position.
     *
     * @param car   - the car that owns the wheel
     * @param pose  - current car pose
     * @param wheel - wheel metadata in sprite pixels
     * @returns screen-space wheel center
     */
    private _getWheelScreenPos(
        car: CarState,
        pose: CarPose,
        wheel: WheelSpec,
    ): { x: number; y: number } {
        const localX = -pose.width / 2 + wheel.x * pose.spriteScale;
        const localY = -pose.height / 2 + wheel.y * pose.spriteScale;
        return {
            x: pose.centerX + (car.direction === -1 ? -localX : localX),
            y: pose.centerY + localY,
        };
    }

    /**
     * Adds a particle, dropping the oldest when the cap is reached.
     *
     * @param particle - particle to add
     */
    private _pushParticle(particle: Particle): void {
        if (this.particles.length >= MAX_PARTICLES) {
            this.particles.shift();
        }
        this.particles.push(particle);
    }

    /**
     * Emits tiny dust puffs behind the car's rear wheels.
     *
     * @param car   - emitting car
     * @param pose  - current car pose
     * @param scale - current background scale
     */
    private _emitDust(car: CarState, pose: CarPose, scale: number): void {
        for (const wheel of car.rearWheels) {
            const pos = this._getWheelScreenPos(car, pose, wheel);
            const wheelRadius = wheel.r * pose.spriteScale;
            this._pushParticle({
                kind: 'dust',
                x: pos.x - car.direction * wheelRadius * 0.35,
                y: pos.y + wheelRadius * 0.9,
                vx: (-car.direction * (0.012 + Math.random() * 0.028) + (Math.random() - 0.5) * 0.012) * scale,
                vy: -(0.004 + Math.random() * 0.012) * scale,
                radius: (1.2 + Math.random() * 1.2) * scale,
                growth: (0.0035 + Math.random() * 0.004) * scale,
                age: 0,
                life: 480 + Math.random() * 380,
                maxAlpha: 0.22 + Math.random() * 0.12,
            });
        }
    }

    /**
     * Emits a small exhaust smoke puff from the rear of the car.
     *
     * @param car   - emitting car
     * @param pose  - current car pose
     * @param scale - current background scale
     */
    private _emitSmoke(car: CarState, pose: CarPose, scale: number): void {
        const localX = -pose.width / 2 + pose.width * 0.04;
        const localY = -pose.height / 2 + pose.height * 0.7;
        this._pushParticle({
            kind: 'smoke',
            x: pose.centerX + (car.direction === -1 ? -localX : localX),
            y: pose.centerY + localY,
            vx: (-car.direction * (0.008 + Math.random() * 0.012) + (Math.random() - 0.5) * 0.006) * scale,
            vy: -(0.012 + Math.random() * 0.018) * scale,
            radius: (1.1 + Math.random() * 0.9) * scale,
            growth: (0.0045 + Math.random() * 0.004) * scale,
            age: 0,
            life: 750 + Math.random() * 450,
            maxAlpha: 0.14 + Math.random() * 0.1,
        });
    }

    /**
     * One-time setup: resets traffic/particles and spawns the first car.
     */
    init(): void {
        this.cars = [];
        this.carDeck = [];
        this.particles = [];
        this.time = 0;
        this.spawnTimer = 0;
        this.spawnDelay = INITIAL_SPAWN_DELAY;
        this._spawnCar(INITIAL_CAR_PROGRESS);
    }

    /**
     * Advances active cars, their speed modulation/wheel rotation, spawns,
     * and dust/smoke particles.
     */
    update(deltaTime: number): void {
        if (!this.ready) {
            return;
        }
        const frameDelta = Math.min(deltaTime, 250);
        if (frameDelta <= 0) {
            return;
        }
        this.time += frameDelta;

        const canvasW = this.canvas.width;
        const canvasH = this.canvas.height;
        const layout = this._getLayout(canvasW, canvasH);
        const travel = this._getTravel(layout, canvasW);
        if (travel <= 0) {
            return;
        }

        if (this.cars.length < MAX_ACTIVE_CARS) {
            this.spawnTimer += frameDelta;
            if (this.spawnTimer >= this.spawnDelay && this._spawnCar(0)) {
                this.spawnTimer = 0;
                this.spawnDelay = SPAWN_DELAY_MIN + Math.random() * (SPAWN_DELAY_MAX - SPAWN_DELAY_MIN);
            }
        }

        const trackHalf = TRACK_HALF_WIDTH_BG * layout.scale;
        const meetDistance = MEET_DISTANCE_BG * layout.scale;
        const response = Math.min(1, frameDelta / SPEED_RESPONSE_MS);
        const centerXs = this.cars.map((car) => car.direction === 1
            ? -trackHalf + car.progress * travel
            : canvasW + trackHalf - car.progress * travel);

        for (let i = this.cars.length - 1; i >= 0; i--) {
            const car = this.cars[i];
            let meetFactor = 1;
            if (meetDistance > 0) {
                for (let j = 0; j < this.cars.length; j++) {
                    if (j === i || j >= this.cars.length) {
                        continue;
                    }
                    const dx = Math.abs(centerXs[i] - centerXs[j]);
                    if (dx < meetDistance) {
                        const factor = MEET_SLOW_FACTOR + (1 - MEET_SLOW_FACTOR) * (dx / meetDistance);
                        meetFactor = Math.min(meetFactor, factor);
                    }
                }
            }

            const variation = 1 + SPEED_VARIATION_AMPLITUDE * Math.sin(
                (this.time / car.speedPeriod) * Math.PI * 2 + car.speedPhase,
            );
            const targetFactor = variation * meetFactor;
            car.speedFactor += (targetFactor - car.speedFactor) * response;

            const distance = car.speedBgPxPerMs * layout.scale * car.speedFactor * frameDelta;
            car.progress += distance / travel;

            if (car.wheels.length > 0) {
                const size = this._getCarDrawSize(car, layout);
                const spriteScale = size.width / car.img.naturalWidth;
                const radius = Math.max(1, car.wheels[0].r * spriteScale);
                car.wheelAngle = (car.wheelAngle + distance / radius) % (Math.PI * 2);
            }

            if (car.progress >= 1) {
                this.cars.splice(i, 1);
                continue;
            }

            const pose = this._getCarPose(car, layout, travel, canvasW);
            car.dustTimer += frameDelta * Math.max(0.3, car.speedFactor);
            while (car.dustTimer >= DUST_EMIT_INTERVAL) {
                car.dustTimer -= DUST_EMIT_INTERVAL;
                this._emitDust(car, pose, layout.scale);
            }
            car.smokeTimer += frameDelta;
            if (car.smokeTimer >= car.nextSmokeIn) {
                car.smokeTimer = 0;
                car.nextSmokeIn = SMOKE_INTERVAL_MIN + Math.random() * (SMOKE_INTERVAL_MAX - SMOKE_INTERVAL_MIN);
                this._emitSmoke(car, pose, layout.scale);
            }
        }

        for (let i = this.particles.length - 1; i >= 0; i--) {
            const particle = this.particles[i];
            particle.age += frameDelta;
            if (particle.age >= particle.life) {
                this.particles.splice(i, 1);
                continue;
            }
            particle.x += particle.vx * frameDelta;
            particle.y += particle.vy * frameDelta;
            particle.radius += particle.growth * frameDelta;
        }
    }

    /**
     * Draws the road background with a cover fit, or a simple procedural
     * fallback if the image could not be loaded.
     */
    private _drawBackground(ctx: CanvasRenderingContext2D, layout: SceneLayout): void {
        const canvasW = this.canvas.width;
        const canvasH = this.canvas.height;

        if (this.backgroundImg) {
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(
                this.backgroundImg,
                layout.offsetX,
                layout.offsetY,
                layout.drawW,
                layout.drawH,
            );
            return;
        }

        const y = (bgY: number) => layout.offsetY + (bgY / BACKGROUND_HEIGHT) * layout.drawH;
        const sky = ctx.createLinearGradient(0, 0, 0, y(FALLBACK_HORIZON_Y));
        sky.addColorStop(0, FALLBACK_SKY_TOP);
        sky.addColorStop(1, FALLBACK_SKY_BOTTOM);
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, canvasW, y(FALLBACK_HORIZON_Y));
        ctx.fillStyle = FALLBACK_GRASS;
        ctx.fillRect(0, y(FALLBACK_HORIZON_Y), canvasW, canvasH - y(FALLBACK_HORIZON_Y));
        ctx.fillStyle = FALLBACK_ASPHALT;
        ctx.fillRect(0, y(FALLBACK_ROAD_TOP_Y), canvasW, y(FALLBACK_ROAD_BOTTOM_Y) - y(FALLBACK_ROAD_TOP_Y));
        ctx.fillStyle = FALLBACK_ROAD_LINE;
        const lineH = Math.max(1, 2 * layout.scale);
        const dashW = 60 * layout.scale;
        const gapW = 60 * layout.scale;
        const dividerY = y(FALLBACK_DIVIDER_Y) - lineH / 2;
        for (let x = 0; x < canvasW; x += dashW + gapW) {
            ctx.fillRect(x, dividerY, dashW, lineH);
        }
    }

    /**
     * Draws all active dust and smoke puffs (beneath the cars).
     */
    private _drawParticles(ctx: CanvasRenderingContext2D): void {
        for (const particle of this.particles) {
            const progress = Math.min(1, particle.age / particle.life);
            const alpha = particle.maxAlpha * Math.pow(1 - progress, 1.3);
            if (alpha <= 0.004) {
                continue;
            }
            ctx.fillStyle = particle.kind === 'dust'
                ? `rgba(206, 198, 184, ${alpha})`
                : `rgba(202, 208, 218, ${alpha})`;
            ctx.beginPath();
            ctx.arc(particle.x, particle.y, Math.max(0.5, particle.radius), 0, Math.PI * 2);
            ctx.fill();
        }
    }

    /**
     * Overlays a rolling wheel: dark tire, light hub, and rotating spokes.
     *
     * @param ctx       - canvas context
     * @param x         - wheel center X in local car coordinates
     * @param y         - wheel center Y in local car coordinates
     * @param radius    - outer tire radius (px)
     * @param hubRadius - light hub radius (px)
     * @param angle     - current rotation angle (radians)
     */
    private _drawWheel(
        ctx: CanvasRenderingContext2D,
        x: number,
        y: number,
        radius: number,
        hubRadius: number,
        angle: number,
    ): void {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);

        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fillStyle = WHEEL_TIRE_COLOR;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(0, 0, hubRadius, 0, Math.PI * 2);
        ctx.fillStyle = WHEEL_HUB_COLOR;
        ctx.fill();

        if (hubRadius > 0.8) {
            const spokeCount = hubRadius >= 6 ? 5 : 4;
            const inner = hubRadius * 0.24;
            const outer = hubRadius * 0.74;
            ctx.strokeStyle = WHEEL_SPOKE_COLOR;
            ctx.lineWidth = Math.max(0.8, hubRadius * 0.24);
            ctx.lineCap = 'round';
            for (let i = 0; i < spokeCount; i++) {
                const a = (Math.PI * 2 * i) / spokeCount;
                ctx.beginPath();
                ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
                ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
                ctx.stroke();
            }
            ctx.beginPath();
            ctx.arc(0, 0, Math.max(0.6, hubRadius * 0.16), 0, Math.PI * 2);
            ctx.fillStyle = WHEEL_SPOKE_COLOR;
            ctx.fill();
        }
        ctx.restore();
    }

    /**
     * Draws all active cars in one lane, including their ground shadow,
     * suspension bob, and rotating wheels.
     *
     * @param ctx     - canvas context
     * @param lane    - lane to draw
     * @param layout  - current background layout
     * @param canvasW - canvas width in px
     * @param travel  - lane track length in px
     */
    private _drawLane(
        ctx: CanvasRenderingContext2D,
        lane: Lane,
        layout: SceneLayout,
        canvasW: number,
        travel: number,
    ): void {
        if (travel <= 0) {
            return;
        }

        for (const car of this.cars) {
            if (car.lane !== lane) {
                continue;
            }
            const pose = this._getCarPose(car, layout, travel, canvasW);

            ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
            ctx.beginPath();
            ctx.ellipse(
                pose.centerX,
                pose.centerY + pose.height / 2 - pose.height * 0.02,
                pose.width * 0.42,
                Math.max(1.5, pose.height * 0.06),
                0,
                0,
                Math.PI * 2,
            );
            ctx.fill();

            const bob = Math.sin(this.time * 0.0045 + car.bobPhase) *
                (0.16 + car.speedFactor * 0.18) * layout.scale;
            ctx.save();
            ctx.translate(pose.centerX, pose.centerY + bob);
            if (car.direction === -1) {
                ctx.scale(-1, 1);
            }
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(car.img, -pose.width / 2, -pose.height / 2, pose.width, pose.height);

            if (car.wheels.length > 0) {
                for (const wheel of car.wheels) {
                    const wx = -pose.width / 2 + wheel.x * pose.spriteScale;
                    const wy = -pose.height / 2 + wheel.y * pose.spriteScale;
                    const radius = wheel.r * pose.spriteScale;
                    const hubRadius = wheel.hub * pose.spriteScale;
                    this._drawWheel(ctx, wx, wy, radius, hubRadius, car.wheelAngle);
                }
            }
            ctx.restore();
        }
    }

    /**
     * Called every frame: paints the background, particles, then the far
     * lane, then the near lane.
     */
    render(): void {
        const ctx = this.ctx;
        const canvasW = this.canvas.width;
        const canvasH = this.canvas.height;
        const layout = this._getLayout(canvasW, canvasH);
        const travel = this._getTravel(layout, canvasW);

        this._drawBackground(ctx, layout);
        this._drawParticles(ctx);
        this._drawLane(ctx, 'upper', layout, canvasW, travel);
        this._drawLane(ctx, 'lower', layout, canvasW, travel);
    }

    /**
     * Called when the sidebar/canvas is resized.
     */
    resize(width: number, height: number): void {
        this.canvas.width = width;
        this.canvas.height = height;
    }

    /**
     * Full cleanup: stops the animation loop and resets all state.
     */
    dispose(): void {
        this.disposed = true;
        this.stop();
        this.loadedCars = [];
        this.backgroundImg = null;
        this.cars = [];
        this.carDeck = [];
        this.particles = [];
        this.ready = false;
    }
}
