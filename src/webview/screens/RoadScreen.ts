/**
 * RoadScreen.ts
 * ---------------------------------------------------------------------------
 * A pure Canvas2D scene featuring:
 *   1. A landscape highway background (`assets/screens/road/background.jpg`)
 *   2. Up to two active cartoon vehicles at a time, drawn from all 25
 *      extracted sprites (`assets/screens/road/car-1..25.png`)
 *
 * The background is scaled to COVER the canvas (aspect ratio preserved,
 * centered and cropped on the overflowing axis) so the road always spans
 * the full width at the bottom, whether the view is narrow (Explorer
 * sidebar) or wide (standalone test page).
 *
 * Traffic is calm: at most `MAX_ACTIVE_CARS` (2) cars are on the road at
 * once, one per lane, so they can never collide. Each car enters from
 * off-screen, drives across, and leaves. A shuffled deck cycles through all
 * 25 sprites without repeats until every car has appeared.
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
 *   - Brake lights glow softly at the rear when a car slows down.
 *
 * Sky life:
 *   - A few soft translucent clouds drift slowly across the upper sky.
 *   - Small flapping birds occasionally cross the sky in either direction.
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

/** Number of car sprites available in the road scene. */
const CAR_COUNT = 25;

/** Paths of all car sprites, in `car-1..car-25` order. */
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
const DUST_EMIT_INTERVAL = 125;

/** Min delay (ms) between exhaust smoke puffs. */
const SMOKE_INTERVAL_MIN = 260;

/** Max delay (ms) between exhaust smoke puffs. */
const SMOKE_INTERVAL_MAX = 520;

/** Hard cap on simultaneous dust/smoke particles. */
const MAX_PARTICLES = 90;

/** Number of soft sky clouds drifting across the upper sky. */
const MAX_CLOUDS = 3;

/** Min cloud drift speed (background px/ms). */
const CLOUD_DRIFT_MIN = 0.004;

/** Max cloud drift speed (background px/ms). */
const CLOUD_DRIFT_MAX = 0.009;

/** Maximum simultaneous birds in the sky. */
const MAX_BIRDS = 2;

/** Delay (ms) before the first bird appears. */
const INITIAL_BIRD_DELAY = 2200;

/** Min delay (ms) between bird spawns. */
const BIRD_SPAWN_DELAY_MIN = 7000;

/** Max delay (ms) between bird spawns. */
const BIRD_SPAWN_DELAY_MAX = 14000;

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
 * Per-lane road geometry. The lane's `spriteScale` is the base scale for a
 * standard car; each vehicle multiplies it by its own `CAR_SIZE_SCALES`
 * entry to restore realistic relative proportions.
 */
const LANES: Record<Lane, LaneConfig> = {
    upper: {
        direction: -1,
        groundY: 389.5,
        spriteScale: 0.092,
        speedBgPxPerMs: 0.06,
    },
    lower: {
        direction: 1,
        groundY: 433,
        spriteScale: 0.14,
        speedBgPxPerMs: 0.075,
    },
};

/** A wheel location/radius normalized to the car sprite's dimensions. */
interface WheelSpec {
    /** Wheel center X as a fraction of sprite width (0..1). */
    x: number;
    /** Wheel center Y as a fraction of sprite height (0..1). */
    y: number;
    /** Outer tire radius as a fraction of sprite width. */
    r: number;
    /** Light hub radius as a fraction of sprite width. */
    hub: number;
}

/**
 * Wheel metadata for every car sprite, indexed by `car-N.png` position.
 * Normalized fractions measured from the asset alpha/color data.
 */
const CAR_WHEEL_SPECS: readonly (readonly WheelSpec[])[] = [
    [{ x: 0.1824, y: 0.7426, r: 0.1000, hub: 0.0333 }, { x: 0.8137, y: 0.7426, r: 0.1000, hub: 0.0333 }],
    [{ x: 0.1647, y: 0.7930, r: 0.1020, hub: 0.0333 }, { x: 0.8314, y: 0.7930, r: 0.1020, hub: 0.0333 }],
    [{ x: 0.1647, y: 0.7930, r: 0.1020, hub: 0.0333 }, { x: 0.8314, y: 0.7930, r: 0.1020, hub: 0.0333 }],
    [{ x: 0.1721, y: 0.8301, r: 0.1032, hub: 0.0344 }, { x: 0.8239, y: 0.8301, r: 0.1032, hub: 0.0344 }],
    [{ x: 0.1647, y: 0.7930, r: 0.1020, hub: 0.0333 }, { x: 0.8314, y: 0.7930, r: 0.1020, hub: 0.0333 }],
    [{ x: 0.1647, y: 0.7930, r: 0.1020, hub: 0.0333 }, { x: 0.8314, y: 0.7930, r: 0.1020, hub: 0.0333 }],
    [{ x: 0.1721, y: 0.8172, r: 0.1053, hub: 0.0324 }, { x: 0.8239, y: 0.8172, r: 0.1053, hub: 0.0324 }],
    [{ x: 0.1761, y: 0.7863, r: 0.0985, hub: 0.0303 }, { x: 0.8201, y: 0.7863, r: 0.0985, hub: 0.0303 }],
    [{ x: 0.1647, y: 0.7930, r: 0.1020, hub: 0.0333 }, { x: 0.8314, y: 0.7930, r: 0.1020, hub: 0.0333 }],
    [{ x: 0.1761, y: 0.8172, r: 0.0985, hub: 0.0303 }, { x: 0.7879, y: 0.8172, r: 0.0985, hub: 0.0322 }],
    [{ x: 0.1913, y: 0.8520, r: 0.0985, hub: 0.0303 }, { x: 0.8049, y: 0.8520, r: 0.0985, hub: 0.0303 }],
    [{ x: 0.2405, y: 0.8364, r: 0.0985, hub: 0.0303 }, { x: 0.8201, y: 0.8364, r: 0.0985, hub: 0.0303 }],
    [{ x: 0.1634, y: 0.8471, r: 0.1004, hub: 0.0335 }, { x: 0.8307, y: 0.8471, r: 0.1004, hub: 0.0335 }],
    [{ x: 0.1647, y: 0.7930, r: 0.1020, hub: 0.0333 }, { x: 0.8314, y: 0.7930, r: 0.1020, hub: 0.0333 }],
    [{ x: 0.1824, y: 0.8030, r: 0.1000, hub: 0.0333 }, { x: 0.7980, y: 0.8030, r: 0.1000, hub: 0.0333 }],
    [{ x: 0.1647, y: 0.8610, r: 0.1000, hub: 0.0333 }, { x: 0.3647, y: 0.8610, r: 0.1000, hub: 0.0333 }, { x: 0.8314, y: 0.8610, r: 0.1000, hub: 0.0333 }],
    [{ x: 0.1647, y: 0.8908, r: 0.1000, hub: 0.0333 }, { x: 0.8314, y: 0.8908, r: 0.1000, hub: 0.0333 }],
    [{ x: 0.1647, y: 0.8620, r: 0.1020, hub: 0.0333 }, { x: 0.8314, y: 0.8620, r: 0.1020, hub: 0.0333 }],
    [{ x: 0.1647, y: 0.8610, r: 0.1000, hub: 0.0333 }, { x: 0.8314, y: 0.8610, r: 0.1000, hub: 0.0333 }],
    [{ x: 0.1921, y: 0.8477, r: 0.1074, hub: 0.0331 }, { x: 0.7872, y: 0.8477, r: 0.1074, hub: 0.0331 }],
    [{ x: 0.1647, y: 0.8579, r: 0.1000, hub: 0.0333 }, { x: 0.8314, y: 0.8579, r: 0.1000, hub: 0.0333 }],
    [{ x: 0.2405, y: 0.8648, r: 0.0985, hub: 0.0303 }, { x: 0.8201, y: 0.8648, r: 0.0985, hub: 0.0303 }],
    [{ x: 0.1721, y: 0.8471, r: 0.1032, hub: 0.0344 }, { x: 0.8239, y: 0.8471, r: 0.1032, hub: 0.0344 }],
    [{ x: 0.1647, y: 0.8172, r: 0.1020, hub: 0.0333 }, { x: 0.8314, y: 0.8172, r: 0.1020, hub: 0.0333 }],
    [{ x: 0.1761, y: 0.8364, r: 0.0985, hub: 0.0303 }, { x: 0.8201, y: 0.8364, r: 0.0985, hub: 0.0303 }],
];

/**
 * Global size boost applied to every vehicle on top of the per-car scales.
 * 1.3 makes vehicles match the road background better while keeping the
 * relative proportions intact.
 */
const GLOBAL_CAR_SIZE_SCALE = 1.3;

/**
 * Per-vehicle relative size multiplier (1 = standard car). The source icon
 * set draws every vehicle at a similar pixel width, so this restores
 * real-world proportions: compact cars < 1, vans/pickups around 1.1–1.3,
 * and heavy trucks/buses > 1.3.
 */
const CAR_SIZE_SCALES: readonly number[] = [
    0.94, // car-1  red sports car
    0.92, // car-2  yellow convertible
    0.95, // car-3  white compact MPV
    1.0, // car-4  blue small van
    1.05, // car-5  silver minivan
    0.9, // car-6  red hatchback
    0.9, // car-7  green hatchback
    0.95, // car-8  dark gray compact SUV
    1.05, // car-9  purple wagon
    1.0, // car-10 yellow taxi
    1.08, // car-11 green SUV
    1.12, // car-12 green boxy 4x4
    1.24, // car-13 white/blue delivery van
    1.15, // car-14 green pickup
    0.86, // car-15 red beetle
    1.45, // car-16 yellow dump truck
    1.25, // car-17 red tow truck
    1.45, // car-18 yellow cement mixer
    1.3, // car-19 yellow utility truck
    1.45, // car-20 horse transporter
    1.3, // car-21 gray/white minibus
    1.18, // car-22 police van
    1.0, // car-23 police car
    1.75, // car-24 green city bus
    1.82, // car-25 red/white coach bus
];

/** A loaded car image paired with its wheel metadata and size multiplier. */
interface LoadedCar {
    img: HTMLImageElement;
    wheels: readonly WheelSpec[];
    sizeScale: number;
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
    /** Smoothed brake-light intensity (0 = off, 1 = full glow). */
    brake: number;
    /** Per-vehicle relative size multiplier (1 = standard car). */
    sizeScale: number;
}

/** One soft circle making up a drifting sky cloud. */
interface CloudPuff {
    dx: number;
    dy: number;
    r: number;
}

/** A soft cloud drifting slowly across the upper sky. */
interface CloudState {
    x: number;
    y: number;
    /** Drift speed (px/ms). */
    speed: number;
    /** Half width (px) used for wrapping off-screen. */
    halfW: number;
    puffs: CloudPuff[];
}

/** A small flapping bird crossing the sky. */
interface BirdState {
    x: number;
    y: number;
    /** Horizontal/vertical velocity (px/ms). */
    vx: number;
    vy: number;
    /** Wing half-span (px). */
    size: number;
    /** Wing flap phase (radians). */
    wingPhase: number;
    /** Wing flap speed (rad/ms). */
    wingSpeed: number;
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
 * active vehicles (drawn from all 25 extracted sprites), rolling wheels,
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

    /** Soft clouds drifting across the upper sky. */
    private clouds: CloudState[] = [];

    /** Small birds currently crossing the sky. */
    private birds: BirdState[] = [];

    /** Accumulated scene time (ms) driving speed waves and suspension bob. */
    private time: number = 0;

    /** Accumulated ms since the last spawn attempt. */
    private spawnTimer: number = 0;

    /** Random delay (ms) until the next spawn attempt. */
    private spawnDelay: number = SPAWN_DELAY_MAX;

    /** Accumulated ms since the last bird spawn attempt. */
    private birdSpawnTimer: number = 0;

    /** Random delay (ms) until the next bird spawn attempt. */
    private birdSpawnDelay: number = BIRD_SPAWN_DELAY_MAX;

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
     * Loads the road background and all 25 car sprites.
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
                loaded.push({
                    img,
                    wheels: CAR_WHEEL_SPECS[index] ?? [],
                    sizeScale: CAR_SIZE_SCALES[index] ?? 1,
                });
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
        if (sorted.length > 1 && sorted[1].x - sorted[0].x <= 0.32) {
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
            brake: 0,
            sizeScale: loaded.sizeScale,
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
        const scale =
            LANES[car.lane].spriteScale * car.sizeScale * GLOBAL_CAR_SIZE_SCALE * layout.scale;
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
        };
    }

    /**
     * Converts a wheel's normalized sprite coordinates into screen position.
     *
     * @param car   - the car that owns the wheel
     * @param pose  - current car pose
     * @param wheel - wheel metadata as fractions of the sprite dimensions
     * @returns screen-space wheel center
     */
    private _getWheelScreenPos(
        car: CarState,
        pose: CarPose,
        wheel: WheelSpec,
    ): { x: number; y: number } {
        const localX = -pose.width / 2 + wheel.x * pose.width;
        const localY = -pose.height / 2 + wheel.y * pose.height;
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
            const wheelRadius = wheel.r * pose.width;
            this._pushParticle({
                kind: 'dust',
                x: pos.x - car.direction * wheelRadius * 0.35,
                y: pos.y + wheelRadius * 0.9,
                vx: (-car.direction * (0.012 + Math.random() * 0.028) + (Math.random() - 0.5) * 0.012) * scale,
                vy: -(0.004 + Math.random() * 0.012) * scale,
                radius: (0.9 + Math.random() * 0.9) * scale,
                growth: (0.0025 + Math.random() * 0.003) * scale,
                age: 0,
                life: 420 + Math.random() * 320,
                maxAlpha: 0.18 + Math.random() * 0.1,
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
            radius: (0.9 + Math.random() * 0.7) * scale,
            growth: (0.003 + Math.random() * 0.003) * scale,
            age: 0,
            life: 700 + Math.random() * 400,
            maxAlpha: 0.12 + Math.random() * 0.08,
        });
    }

    /**
     * Builds the soft translucent clouds that drift across the upper sky.
     *
     * @returns cloud states spread across the canvas width
     */
    private _createClouds(): CloudState[] {
        const clouds: CloudState[] = [];
        const canvasW = this.canvas.width;
        const canvasH = this.canvas.height;
        if (canvasW <= 0 || canvasH <= 0) {
            return clouds;
        }
        const layout = this._getLayout(canvasW, canvasH);
        for (let i = 0; i < MAX_CLOUDS; i++) {
            const size = (0.75 + Math.random() * 0.45) * layout.scale;
            const puffs: CloudPuff[] = [
                { dx: 0, dy: 0, r: 18 * size },
                { dx: -17 * size, dy: 4 * size, r: 13 * size },
                { dx: 17 * size, dy: 4 * size, r: 13 * size },
                { dx: -30 * size, dy: 8 * size, r: 9 * size },
                { dx: 30 * size, dy: 8 * size, r: 9 * size },
            ];
            let halfW = 0;
            for (const puff of puffs) {
                halfW = Math.max(halfW, Math.abs(puff.dx) + puff.r);
            }
            clouds.push({
                x: ((i + 0.15 + Math.random() * 0.7) / MAX_CLOUDS) * canvasW,
                y: (0.07 + Math.random() * 0.26) * canvasH,
                speed: (CLOUD_DRIFT_MIN + Math.random() * (CLOUD_DRIFT_MAX - CLOUD_DRIFT_MIN)) * layout.scale,
                halfW,
                puffs,
            });
        }
        return clouds;
    }

    /**
     * Spawns a bird just outside one horizontal edge of the sky.
     *
     * @param layout  - current background layout
     * @param canvasW - canvas width in px
     * @param canvasH - canvas height in px
     */
    private _spawnBird(layout: SceneLayout, canvasW: number, canvasH: number): void {
        const direction: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
        const size = (4 + Math.random() * 2.5) * layout.scale;
        const margin = size * 6;
        this.birds.push({
            x: direction === 1 ? -margin : canvasW + margin,
            y: (0.05 + Math.random() * 0.3) * canvasH,
            vx: direction * (0.035 + Math.random() * 0.025) * layout.scale,
            vy: (Math.random() - 0.5) * 0.008 * layout.scale,
            size,
            wingPhase: Math.random() * Math.PI * 2,
            wingSpeed: 0.014 + Math.random() * 0.008,
        });
    }

    /**
     * One-time setup: resets traffic, particles, sky life, and spawns the
     * first car.
     */
    init(): void {
        this.cars = [];
        this.carDeck = [];
        this.particles = [];
        this.clouds = this._createClouds();
        this.birds = [];
        this.time = 0;
        this.spawnTimer = 0;
        this.spawnDelay = INITIAL_SPAWN_DELAY;
        this.birdSpawnTimer = 0;
        this.birdSpawnDelay = INITIAL_BIRD_DELAY;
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

        for (const cloud of this.clouds) {
            cloud.x += cloud.speed * frameDelta;
            if (cloud.x - cloud.halfW > canvasW) {
                cloud.x = -cloud.halfW;
            }
        }

        this.birdSpawnTimer += frameDelta;
        if (this.birdSpawnTimer >= this.birdSpawnDelay) {
            this.birdSpawnTimer = 0;
            this.birdSpawnDelay =
                BIRD_SPAWN_DELAY_MIN + Math.random() * (BIRD_SPAWN_DELAY_MAX - BIRD_SPAWN_DELAY_MIN);
            if (this.birds.length < MAX_BIRDS) {
                this._spawnBird(layout, canvasW, canvasH);
            }
        }
        for (let i = this.birds.length - 1; i >= 0; i--) {
            const bird = this.birds[i];
            bird.x += bird.vx * frameDelta;
            bird.y += bird.vy * frameDelta;
            bird.wingPhase += bird.wingSpeed * frameDelta;
            const margin = bird.size * 6;
            if (bird.x < -margin || bird.x > canvasW + margin) {
                this.birds.splice(i, 1);
            }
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
            const brakeTarget = meetFactor < 0.999
                ? Math.min(1, (1 - meetFactor) / (1 - MEET_SLOW_FACTOR))
                : 0;
            car.brake += (brakeTarget - car.brake) * response;

            const distance = car.speedBgPxPerMs * layout.scale * car.speedFactor * frameDelta;
            car.progress += distance / travel;

            if (car.wheels.length > 0) {
                const size = this._getCarDrawSize(car, layout);
                const radius = Math.max(1, car.wheels[0].r * size.width);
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
     * Draws the drifting translucent clouds in the upper sky.
     */
    private _drawClouds(ctx: CanvasRenderingContext2D): void {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        for (const cloud of this.clouds) {
            ctx.beginPath();
            for (const puff of cloud.puffs) {
                const px = cloud.x + puff.dx;
                const py = cloud.y + puff.dy;
                ctx.moveTo(px + puff.r, py);
                ctx.arc(px, py, puff.r, 0, Math.PI * 2);
            }
            ctx.fill();
        }
    }

    /**
     * Draws the small flapping birds crossing the sky.
     */
    private _drawBirds(ctx: CanvasRenderingContext2D): void {
        ctx.strokeStyle = 'rgba(42, 72, 102, 0.72)';
        ctx.lineCap = 'round';
        for (const bird of this.birds) {
            ctx.lineWidth = Math.max(1, bird.size * 0.22);
            const lift = Math.sin(bird.wingPhase) * bird.size * 0.55;
            ctx.beginPath();
            ctx.moveTo(bird.x - bird.size, bird.y - lift);
            ctx.quadraticCurveTo(
                bird.x - bird.size * 0.45,
                bird.y - lift * 0.25 - bird.size * 0.12,
                bird.x,
                bird.y,
            );
            ctx.quadraticCurveTo(
                bird.x + bird.size * 0.45,
                bird.y - lift * 0.25 - bird.size * 0.12,
                bird.x + bird.size,
                bird.y - lift,
            );
            ctx.stroke();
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
                    const wx = -pose.width / 2 + wheel.x * pose.width;
                    const wy = -pose.height / 2 + wheel.y * pose.height;
                    const radius = wheel.r * pose.width;
                    const hubRadius = wheel.hub * pose.width;
                    this._drawWheel(ctx, wx, wy, radius, hubRadius, car.wheelAngle);
                }
            }

            if (car.brake > 0.02) {
                const alpha = Math.min(1, car.brake);
                const lightX = -pose.width * 0.44;
                const lightY = pose.height * 0.08;
                const glowR = Math.max(4, pose.width * 0.16);
                const gradient = ctx.createRadialGradient(lightX, lightY, 0, lightX, lightY, glowR);
                gradient.addColorStop(0, `rgba(255, 92, 72, ${0.6 * alpha})`);
                gradient.addColorStop(0.45, `rgba(255, 70, 52, ${0.24 * alpha})`);
                gradient.addColorStop(1, 'rgba(255, 60, 45, 0)');
                ctx.fillStyle = gradient;
                ctx.beginPath();
                ctx.arc(lightX, lightY, glowR, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = `rgba(255, 215, 190, ${0.7 * alpha})`;
                ctx.beginPath();
                ctx.arc(lightX, lightY, Math.max(0.7, pose.width * 0.024), 0, Math.PI * 2);
                ctx.fill();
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
        this._drawClouds(ctx);
        this._drawBirds(ctx);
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
        this.clouds = [];
        this.birds = [];
        this.ready = false;
    }
}
