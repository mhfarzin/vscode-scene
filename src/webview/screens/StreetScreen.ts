/**
 * StreetScreen.ts
 * ---------------------------------------------------------------------------
 * A pure Canvas2D scene featuring:
 *   1. A responsive modular streetscape assembled from parts extracted from
 *      the Vecteezy houses EPS: street blocks (`blocks/block-1..8.png`),
 *      snow overlays, procedural sky, hills, fence, sidewalk, and a two-lane
 *      street that fill ANY viewport width.
 *   2. Up to three active cartoon vehicles at a time, drawn from 25 car
 *      sprites (`car-1..25.png`) and 4 motorbike sprites (`bike-1..4.png`)
 *
 * Layout is computed in a fixed world coordinate system (WORLD_HEIGHT =
 * 1250 units, matching the EPS artwork at half resolution). Large views scale
 * by `canvasHeight / WORLD_HEIGHT` so the whole scene fits. Short views zoom
 * in on the bottom-anchored street content (`FOCUS_WORLD_HEIGHT`) to crop the
 * empty upper sky and keep buildings and vehicles legible. The visible world
 * width follows the viewport width; street blocks are shuffled into a
 * repeating row until the full width is covered.
 *
 * Traffic is calm: at most `MAX_ACTIVE_CARS` (2) cars are on the street at
 * once, one per lane, so they can never collide. Each car enters from
 * off-screen, drives across, and leaves. A shuffled deck cycles through all
 * sprites (motorbikes weighted 3×) until every vehicle has appeared.
 *
 * Natural motion:
 *   - Wheel overlays (tire + hub + rotating spokes) rotate by
 *     `angle = distance / radius`, matching the exact rolling speed.
 *   - Speed is gently modulated around each car's base speed by a slow
 *     sine wave, and both cars ease off the throttle when they pass close
 *     to each other.
 *   - A subtle vertical suspension bob and a soft ground shadow make the
 *     cars feel planted on the street.
 *   - Small dust puffs kick up behind the rear wheels and tiny exhaust
 *     smoke puffs rise from the back of each car.
 *   - Brake lights glow softly at the rear when a car slows down.
 *
 * Sky life:
 *   - Gentle snowflakes with varied soft/crystal shapes drift down slowly.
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
 * @param relativePath - e.g. 'screens/street/blocks/block-1.png'
 * @returns the absolute webview URL for the asset
 */
function assetsUrl(relativePath: string): string {
    const base = (window as any).__ASSETS_BASE_URI__ || '';
    return `${base.replace(/\/+$/, '')}/${relativePath}`;
}

// --------------------------------------------------------------------------
// Constants
// --------------------------------------------------------------------------

/** Street block sprite paths (relative to `assets/`). */
const STREET_BLOCK_FILES: readonly string[] = Array.from(
    { length: 8 },
    (_, index) => `screens/street/blocks/block-${index + 1}.png`,
);

/** Snow overlay paths for street blocks (relative to `assets/`). */
const STREET_BLOCK_SNOW_FILES: readonly string[] = Array.from(
    { length: 8 },
    (_, index) => `screens/street/blocks/block-snow-${index + 1}.png`,
);

/** World height in layout units; everything scales by canvasHeight / WORLD_HEIGHT. */
const WORLD_HEIGHT = 1250;

/**
 * Bottom-anchored world height kept visible when the view is too short for the
 * full world. Crops the empty upper sky so the street content stays readable.
 */
const FOCUS_WORLD_HEIGHT = 640;

/** Minimum visible world width (about one street block) before zoom stops. */
const MIN_VISIBLE_WORLD_WIDTH = 450;

/** Minimum scale for short views so buildings and vehicles stay legible. */
const MIN_SCENE_SCALE = 0.6;

/** World Y above which birds fly (above the hills and rooftops). */
const BIRD_SKY_BOTTOM_WORLD_Y = 650;

/** World-space vertical layout bands (half-resolution EPS coordinates). */
const BUILDING_BASE_Y = 999;
const LAWN_TOP_Y = 997;
const LAWN_BOTTOM_Y = 1053;
const LAWN_DARK_TOP_Y = 1040;
const SIDEWALK_BOTTOM_Y = 1070;
const STREET_TOP_Y = 1070;
const STREET_BOTTOM_Y = 1208;
const STREET_DASH_TOP_Y = 1135;
const STREET_DASH_HEIGHT = 7.5;
const STREET_DASH_LENGTH = 76;
const STREET_DASH_PERIOD = 169.5;
const BOTTOM_GRASS_DARK_END_Y = 1233;
const FENCE_TOP_Y = 996.5;
const FENCE_BOTTOM_Y = 1038.5;
const FENCE_PICKET_WIDTH = 14;
const FENCE_PICKET_PERIOD = 22.25;
const FENCE_RAIL_TOP_A = 1012;
const FENCE_RAIL_TOP_B = 1024;
const FENCE_RAIL_HEIGHT = 4;

/** Flat palette sampled from the EPS artwork (with winter snow tones). */
const SKY_COLOR = '#cdebf2';
const HILL_FAR_COLOR = '#bce1e2';
const HILL_NEAR_COLOR = '#a1ccc9';
const SNOW_BANK_COLOR = '#f8fcff';
const SNOW_GROUND_COLOR = '#e3f0f7';
const SNOW_SHADE_COLOR = '#cfe1eb';
const SNOW_SIDEWALK_COLOR = '#d7e6ee';
const STREET_COLOR = '#797878';
const STREET_DASH_COLOR = '#e5e5e4';
const STREET_SLUSH_COLOR = 'rgba(240, 248, 252, 0.26)';
const SNOW_BANK_SHADOW_COLOR = 'rgba(176, 202, 218, 0.55)';
const FENCE_COLOR = '#ffffff';

/** Number of car sprites available in the street scene. */
const CAR_COUNT = 25;

/** Number of motorbike sprites available in the street scene. */
const BIKE_COUNT = 4;

/** Paths of all car sprites, in `car-1..car-25` order. */
const CAR_FILES: readonly string[] = Array.from(
    { length: CAR_COUNT },
    (_, index) => `screens/street/car-${index + 1}.png`,
);

/** Paths of all motorbike sprites, in `bike-1..bike-4` order. */
const BIKE_FILES: readonly string[] = Array.from(
    { length: BIKE_COUNT },
    (_, index) => `screens/street/bike-${index + 1}.png`,
);

/** Snow overlay paths for cars (relative to `assets/`). */
const CAR_SNOW_FILES: readonly string[] = Array.from(
    { length: CAR_COUNT },
    (_, index) => `screens/street/snow/car-snow-${index + 1}.png`,
);

/** Snow overlay paths for motorbikes (relative to `assets/`). */
const BIKE_SNOW_FILES: readonly string[] = Array.from(
    { length: BIKE_COUNT },
    (_, index) => `screens/street/snow/bike-snow-${index + 1}.png`,
);

/** All vehicle sprite paths (cars first, then motorbikes). */
const VEHICLE_FILES: readonly string[] = [...CAR_FILES, ...BIKE_FILES];

/** All vehicle snow overlay paths, aligned with `VEHICLE_FILES`. */
const VEHICLE_SNOW_FILES: readonly string[] = [...CAR_SNOW_FILES, ...BIKE_SNOW_FILES];

/** Spawn weights: motorbikes appear 3x as often as each car. */
const VEHICLE_WEIGHTS: readonly number[] = [
    ...Array.from({ length: CAR_COUNT }, () => 1),
    ...Array.from({ length: BIKE_COUNT }, () => 3),
];

/** Maximum number of cars active on the street at the same time. */
const MAX_ACTIVE_CARS = 3;

/** Maximum cars allowed in a single lane. */
const MAX_CARS_PER_LANE = 2;

/** Minimum world-unit gap required ahead of a newly spawned car. */
const SPAWN_SAFE_GAP_WORLD = 220;

/** World-unit gap below which a following car slows down. */
const FOLLOW_DISTANCE_WORLD = 170;

/** Slowest multiplier when a car is right behind another in the same lane. */
const FOLLOW_MIN_FACTOR = 0.35;

/** Min delay (ms) before spawning the next car while a slot is free. */
const SPAWN_DELAY_MIN = 1600;

/** Max delay (ms) before spawning the next car while a slot is free. */
const SPAWN_DELAY_MAX = 3800;

/** Delay (ms) before the second car spawns at scene start. */
const INITIAL_SPAWN_DELAY = 900;

/** Initial screen-entry progress (0..1) of the very first car. */
const INITIAL_CAR_PROGRESS = 0.16;

/** Extra horizontal margin (world units) before a car is fully off-screen. */
const TRACK_HALF_WIDTH_WORLD = 100;

/** Amplitude of the slow natural speed variation (±9% of base speed). */
const SPEED_VARIATION_AMPLITUDE = 0.09;

/** Min period (ms) of a car's speed-variation wave. */
const SPEED_VARIATION_PERIOD_MIN = 4200;

/** Max period (ms) of a car's speed-variation wave. */
const SPEED_VARIATION_PERIOD_MAX = 7800;

/** Horizontal distance (world units) within which cars slow for each other. */
const MEET_DISTANCE_WORLD = 240;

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

/** Target number of falling snowflakes per world-unit width. */
const SNOWFLAKE_DENSITY = 0.07;

/** Minimum number of falling snowflakes. */
const MIN_SNOWFLAKES = 38;

/** Maximum number of falling snowflakes. */
const MAX_SNOWFLAKES = 150;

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

// --------------------------------------------------------------------------
// Types
// --------------------------------------------------------------------------

/** The two lanes of the street. */
type Lane = 'upper' | 'lower';

/** Static configuration of one lane. */
interface LaneConfig {
    /** 1 = faces/moves right, -1 = faces/moves left (sprite is flipped). */
    direction: 1 | -1;
    /** Street ground line (wheel contact) in world units. */
    groundY: number;
    /** Base sprite-pixel to world-unit scale for a standard car. */
    spriteScale: number;
    /** Speed in world units per millisecond (scaled with the view). */
    speedBgPxPerMs: number;
}

/**
 * Per-lane street geometry. The lane's `spriteScale` is the base scale for a
 * standard car; each vehicle multiplies it by its own `CAR_SIZE_SCALES`
 * entry to restore realistic relative proportions.
 */
const LANES: Record<Lane, LaneConfig> = {
    upper: {
        direction: -1,
        groundY: 1131,
        spriteScale: 0.22,
        speedBgPxPerMs: 0.15,
    },
    lower: {
        direction: 1,
        groundY: 1203,
        spriteScale: 0.29,
        speedBgPxPerMs: 0.18,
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

/** Normalized wheel metadata for the four motorbike sprites (all face right). */
const BIKE_WHEEL_SPECS: readonly (readonly WheelSpec[])[] = [
    [{ x: 0.1759, y: 0.8852, r: 0.1034, hub: 0.0428 }, { x: 0.8931, y: 0.8852, r: 0.1034, hub: 0.0428 }],
    [{ x: 0.2107, y: 0.8889, r: 0.124, hub: 0.0521 }, { x: 0.8719, y: 0.8889, r: 0.124, hub: 0.0521 }],
    [{ x: 0.1699, y: 0.8889, r: 0.1456, hub: 0.0612 }, { x: 0.8786, y: 0.8889, r: 0.1456, hub: 0.0612 }],
    [{ x: 0.1679, y: 0.8852, r: 0.1157, hub: 0.0486 }, { x: 0.8657, y: 0.8556, r: 0.1157, hub: 0.0486 }],
];

/** Combined wheel metadata aligned with `VEHICLE_FILES`. */
const VEHICLE_WHEEL_SPECS: readonly (readonly WheelSpec[])[] = [
    ...CAR_WHEEL_SPECS,
    ...BIKE_WHEEL_SPECS,
];

/**
 * Global size boost applied to every vehicle on top of the per-car scales.
 * 1.3 makes vehicles match the street background better while keeping the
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
    1.0, // car-1  red sports car
    1.0, // car-2  yellow convertible
    1.0, // car-3  white compact MPV
    1.0, // car-4  blue small van
    1.0, // car-5  silver minivan
    1.0, // car-6  red hatchback
    1.0, // car-7  green hatchback
    1.0, // car-8  dark gray compact SUV
    1.0, // car-9  purple wagon
    1.0, // car-10 yellow taxi
    1.0, // car-11 green SUV
    1.0, // car-12 green boxy 4x4
    1.0, // car-13 white/blue delivery van
    1.0, // car-14 green pickup
    1.0, // car-15 red beetle
    1.0, // car-16 yellow dump truck
    1.0, // car-17 red tow truck
    1.0, // car-18 yellow cement mixer
    1.0, // car-19 yellow utility truck
    1.0, // car-20 horse transporter
    1.0, // car-21 gray/white minibus
    1.0, // car-22 police van
    1.0, // car-23 police car
    1.0, // car-24 green city bus
    1.0, // car-25 red/white coach bus
];

/** Per-vehicle size multipliers for the four motorbikes (same height as cars). */
const BIKE_SIZE_SCALES: readonly number[] = [1.3, 1.3, 1.3, 1.3];

/** Combined size scales aligned with `VEHICLE_FILES`. */
const VEHICLE_SIZE_SCALES: readonly number[] = [...CAR_SIZE_SCALES, ...BIKE_SIZE_SCALES];

/** All current sprites face right; flag kept for future left-facing sources. */
const VEHICLE_FACES_LEFT: readonly boolean[] = Array.from(
    { length: CAR_COUNT + BIKE_COUNT },
    () => false,
);

/** A loaded car image paired with its wheel metadata and size multiplier. */
interface LoadedCar {
    img: HTMLImageElement;
    snowImg: HTMLImageElement | null;
    wheels: readonly WheelSpec[];
    sizeScale: number;
    /** Weight in the shuffled traffic deck (motorbikes = 3). */
    weight: number;
    /** True when the source sprite faces left instead of right. */
    facesLeft: boolean;
}

/** Runtime state for one moving car. */
interface CarState {
    img: HTMLImageElement;
    snowImg: HTMLImageElement | null;
    lane: Lane;
    direction: 1 | -1;
    /** True when the source sprite faces left instead of right. */
    facesLeft: boolean;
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

/** One placed street block in the repeating row (world coordinates). */
interface StreetBlockPlacement {
    img: HTMLImageElement;
    snowImg: HTMLImageElement | null;
    x: number;
    width: number;
    height: number;
}

/** One gently falling snowflake (world coordinates). */
interface Snowflake {
    x: number;
    y: number;
    /** Fall speed (world units/ms). */
    vy: number;
    /** Base horizontal drift (world units/ms). */
    vx: number;
    /** Horizontal sway amplitude (world units/ms). */
    sway: number;
    /** Sway phase (radians). */
    phase: number;
    /** Sway speed (rad/ms). */
    phaseSpeed: number;
    /** Flake radius in world units. */
    radius: number;
    /** Opacity. */
    alpha: number;
    /** Cached snowflake sprite index (shape variant). */
    sprite: number;
    /** Current rotation (radians). */
    rotation: number;
    /** Rotation speed (rad/ms). */
    rotationSpeed: number;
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

/** Computed world-to-screen scale and visible world area. */
interface SceneLayout {
    /** Screen pixels per world unit. */
    scale: number;
    /** Visible world width (canvasWidth / scale). */
    worldW: number;
    /** Screen-space Y offset for world coordinates (negative when zoomed in). */
    offsetY: number;
    /** Top visible world Y (0 when the whole world fits, > 0 when zoomed in). */
    topWorldY: number;
}

// --------------------------------------------------------------------------
// StreetScreen
// --------------------------------------------------------------------------

/**
 * StreetScreen — a Canvas2D scene showing a calm winter neighborhood street
 * with at most three active vehicles (25 cars + 4 motorbikes), rolling wheels,
 * speed variation, passing slowdowns, dust, and exhaust smoke.
 */
export class StreetScreen extends BaseScreen {
    /** True once `dispose()` has been called — guards async `start()`. */
    private disposed: boolean = false;

    /** Loaded, valid car assets with their wheel specs. */
    private loadedCars: LoadedCar[] = [];

    /** Loaded building/street block sprites. */
    private loadedBlocks: HTMLImageElement[] = [];

    /** Snow overlays aligned with `loadedBlocks`. */
    private loadedBlockSnows: (HTMLImageElement | null)[] = [];

    /** Cached sky + snow-capped hills backdrop (rebuilt on resize). */
    private skyCacheCanvas: HTMLCanvasElement | null = null;

    /** Canvas dimensions the sky cache was rendered for. */
    private skyCacheW: number = 0;
    private skyCacheH: number = 0;

    /** Cached snowflake shape textures (soft dots, crystals, clusters). */
    private snowSprites: HTMLCanvasElement[] = [];

    /** Falling snowflakes (world coordinates). */
    private snowflakes: Snowflake[] = [];

    /** Current repeating street row layout for the visible world width. */
    private streetBlocks: StreetBlockPlacement[] = [];

    /** World width the cached street row was built for. */
    private streetWorldWidth: number = -1;

    /** Shuffle deck for street blocks (avoids immediate repeats). */
    private blockDeck: number[] = [];

    /** Last placed block index (prevents repeats across deck refills). */
    private lastBlockIndex: number = -1;

    /** Currently active car instances (at most `MAX_ACTIVE_CARS`). */
    private cars: CarState[] = [];

    /** Indices into `loadedCars` for the current weighted shuffle cycle. */
    private carDeck: number[] = [];

    /** Last vehicle index drawn (avoids immediate repeats). */
    private lastCarIndex: number = -1;

    /** Active dust/smoke particles. */
    private particles: Particle[] = [];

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
     * Loads street blocks, snow overlays, and all vehicle sprites.
     * Any failed image is skipped.
     */
    private async _loadAssets(): Promise<void> {
        const blocks: HTMLImageElement[] = [];
        const blockSnows: (HTMLImageElement | null)[] = [];
        for (let index = 0; index < STREET_BLOCK_FILES.length; index++) {
            const file = STREET_BLOCK_FILES[index];
            try {
                const img = await this._loadImage(file);
                let snowImg: HTMLImageElement | null = null;
                try {
                    snowImg = await this._loadImage(STREET_BLOCK_SNOW_FILES[index]);
                } catch (err) {
                    console.error(`[Street] Failed to load ${STREET_BLOCK_SNOW_FILES[index]}`, err);
                }
                blocks.push(img);
                blockSnows.push(snowImg);
            } catch (err) {
                console.error(`[Street] Failed to load ${file}`, err);
            }
            if (this.disposed) {
                return;
            }
        }
        this.loadedBlocks = blocks;
        this.loadedBlockSnows = blockSnows;

        const loaded: LoadedCar[] = [];
        for (let index = 0; index < VEHICLE_FILES.length; index++) {
            try {
                const img = await this._loadImage(VEHICLE_FILES[index]);
                let snowImg: HTMLImageElement | null = null;
                try {
                    snowImg = await this._loadImage(VEHICLE_SNOW_FILES[index]);
                } catch (err) {
                    console.error(`[Street] Failed to load ${VEHICLE_SNOW_FILES[index]}`, err);
                }
                loaded.push({
                    img,
                    snowImg,
                    wheels: VEHICLE_WHEEL_SPECS[index] ?? [],
                    sizeScale: VEHICLE_SIZE_SCALES[index] ?? 1,
                    weight: VEHICLE_WEIGHTS[index] ?? 1,
                    facesLeft: VEHICLE_FACES_LEFT[index] ?? false,
                });
            } catch (err) {
                console.error(`[Street] Failed to load ${VEHICLE_FILES[index]}`, err);
            }
            if (this.disposed) {
                return;
            }
        }

        this.loadedCars = loaded;
        this.ready = loaded.length > 0;
        console.log(`[Street] Loaded ${loaded.length} car sprites, ${blocks.length} street blocks`);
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
            const deck: number[] = [];
            for (let index = 0; index < this.loadedCars.length; index++) {
                const weight = Math.max(1, Math.round(this.loadedCars[index].weight));
                for (let copy = 0; copy < weight; copy++) {
                    deck.push(index);
                }
            }
            for (let i = deck.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [deck[i], deck[j]] = [deck[j], deck[i]];
            }
            this.carDeck = deck;
        }
        let index = this.carDeck.pop();
        if (index === undefined) {
            return null;
        }
        if (this.loadedCars.length > 1 && index === this.lastCarIndex) {
            const altPos = this.carDeck.findIndex((value) => value !== index);
            if (altPos >= 0) {
                const alt = this.carDeck[altPos];
                this.carDeck[altPos] = index;
                index = alt;
            }
        }
        this.lastCarIndex = index;
        return this.loadedCars[index];
    }

    /**
     * Picks the rear-most wheels (including close dual rear axles) that
     * should emit dust.
     *
     * @param wheels    - all wheels of the car
     * @param facesLeft - true when the sprite faces left (rear is at max X)
     * @returns wheels sorted from rear to front, limited to the rear pair
     */
    private _pickRearWheels(wheels: readonly WheelSpec[], facesLeft: boolean): readonly WheelSpec[] {
        const sorted = [...wheels].sort((a, b) => a.x - b.x);
        if (facesLeft) {
            sorted.reverse();
        }
        const rear: WheelSpec[] = [];
        if (sorted.length === 0) {
            return rear;
        }
        rear.push(sorted[0]);
        if (sorted.length > 1 && Math.abs(sorted[1].x - sorted[0].x) <= 0.32) {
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

        const canvasW = this.canvas.width;
        const layout = this._getLayout(canvasW, this.canvas.height);
        if (layout.scale <= 0) {
            return false;
        }
        const travelWorld = canvasW / layout.scale + TRACK_HALF_WIDTH_WORLD * 2;

        const candidates: { lane: Lane; count: number }[] = [];
        for (const lane of ['upper', 'lower'] as const) {
            const sameLane = this.cars.filter((car) => car.lane === lane);
            if (sameLane.length >= MAX_CARS_PER_LANE) {
                continue;
            }
            const safeGap = sameLane.every(
                (car) => (car.progress - initialProgress) * travelWorld >= SPAWN_SAFE_GAP_WORLD,
            );
            if (safeGap) {
                candidates.push({ lane, count: sameLane.length });
            }
        }
        if (candidates.length === 0) {
            return false;
        }
        const minCount = Math.min(...candidates.map((candidate) => candidate.count));
        const best = candidates.filter((candidate) => candidate.count === minCount);
        const lane = best[Math.floor(Math.random() * best.length)].lane;
        const loaded = this._takeNextCar();
        if (!loaded) {
            return false;
        }
        const config = LANES[lane];
        this.cars.push({
            img: loaded.img,
            snowImg: loaded.snowImg,
            lane,
            direction: config.direction,
            facesLeft: loaded.facesLeft,
            progress: initialProgress,
            speedBgPxPerMs: config.speedBgPxPerMs,
            wheels: loaded.wheels,
            rearWheels: this._pickRearWheels(loaded.wheels, loaded.facesLeft),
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
     * Computes world-to-screen scale and visible world width.
     *
     * @param width - canvas width in px
     * @param height - canvas height in px
     * @returns scale and visible world width
     */
    private _getLayout(width: number, height: number): SceneLayout {
        const baseScale = height / WORLD_HEIGHT;
        const zoomScale = Math.min(
            MIN_SCENE_SCALE,
            height / FOCUS_WORLD_HEIGHT,
            width > 0 ? width / MIN_VISIBLE_WORLD_WIDTH : MIN_SCENE_SCALE,
        );
        const scale = Math.max(baseScale, zoomScale);
        const offsetY = height - WORLD_HEIGHT * scale;
        return {
            scale,
            worldW: scale > 0 ? width / scale : 0,
            offsetY,
            topWorldY: scale > 0 ? -offsetY / scale : 0,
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
        return canvasW + TRACK_HALF_WIDTH_WORLD * 2 * layout.scale;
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
        const trackHalf = TRACK_HALF_WIDTH_WORLD * layout.scale;
        const centerX = car.direction === 1
            ? -trackHalf + car.progress * travel
            : canvasW + trackHalf - car.progress * travel;
        const groundY = LANES[car.lane].groundY * layout.scale + layout.offsetY;
        const centerY = groundY - size.height / 2;
        return {
            centerX,
            centerY,
            width: size.width,
            height: size.height,
        };
    }

    /**
     * Returns whether the car transform must be horizontally flipped so the
     * sprite faces its travel direction, accounting for source sprites that
     * already face left.
     *
     * @param car - car to check
     * @returns true when a horizontal flip is required
     */
    private _isFlipped(car: CarState): boolean {
        return car.direction === 1 ? car.facesLeft : !car.facesLeft;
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
            x: pose.centerX + (this._isFlipped(car) ? -localX : localX),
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
                vx: (-car.direction * (0.03 + Math.random() * 0.07) + (Math.random() - 0.5) * 0.03) * scale,
                vy: -(0.01 + Math.random() * 0.03) * scale,
                radius: (2.2 + Math.random() * 2.2) * scale,
                growth: (0.006 + Math.random() * 0.008) * scale,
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
        const localX = car.facesLeft ? pose.width * 0.46 : -pose.width * 0.46;
        const localY = -pose.height / 2 + pose.height * 0.7;
        this._pushParticle({
            kind: 'smoke',
            x: pose.centerX + (this._isFlipped(car) ? -localX : localX),
            y: pose.centerY + localY,
            vx: (-car.direction * (0.02 + Math.random() * 0.03) + (Math.random() - 0.5) * 0.015) * scale,
            vy: -(0.03 + Math.random() * 0.045) * scale,
            radius: (2.2 + Math.random() * 1.75) * scale,
            growth: (0.0075 + Math.random() * 0.0075) * scale,
            age: 0,
            life: 700 + Math.random() * 400,
            maxAlpha: 0.12 + Math.random() * 0.08,
        });
    }

    /**
     * Rebuilds the street row and snow layout whenever the visible world
     * width changes (first frame or viewport resize).
     *
     * @param layout - current layout
     */
    private _ensureWorldLayout(layout: SceneLayout): void {
        if (Math.abs(layout.worldW - this.streetWorldWidth) < 0.5 && this.streetBlocks.length > 0) {
            return;
        }
        this.streetWorldWidth = layout.worldW;
        this._rebuildStreetBlocks(layout.worldW);
        this._rebuildSnow(layout.worldW, layout.topWorldY);
    }

    /**
     * Picks the next street block from a no-repeat shuffled deck.
     *
     * @param count - number of available blocks
     * @returns chosen block index
     */
    private _nextBlockIndex(count: number): number {
        if (this.blockDeck.length === 0) {
            this.blockDeck = Array.from({ length: count }, (_, index) => index);
            for (let i = this.blockDeck.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [this.blockDeck[i], this.blockDeck[j]] = [this.blockDeck[j], this.blockDeck[i]];
            }
            if (count > 1 && this.blockDeck[this.blockDeck.length - 1] === this.lastBlockIndex) {
                const tmp = this.blockDeck[this.blockDeck.length - 1];
                this.blockDeck[this.blockDeck.length - 1] = this.blockDeck[0];
                this.blockDeck[0] = tmp;
            }
        }
        const index = this.blockDeck.pop() ?? 0;
        this.lastBlockIndex = index;
        return index;
    }

    /**
     * Fills the visible world width with shuffled, bottom-aligned street
     * blocks.
     *
     * @param worldW - visible world width
     */
    private _rebuildStreetBlocks(worldW: number): void {
        this.streetBlocks = [];
        this.blockDeck = [];
        this.lastBlockIndex = -1;
        if (this.loadedBlocks.length === 0 || worldW <= 0) {
            return;
        }
        let x = 0;
        let guard = 0;
        while (x < worldW + 200 && guard < 500) {
            guard++;
            const blockIndex = this._nextBlockIndex(this.loadedBlocks.length);
            const img = this.loadedBlocks[blockIndex];
            if (!img) {
                break;
            }
            this.streetBlocks.push({
                img,
                snowImg: this.loadedBlockSnows[blockIndex] ?? null,
                x,
                width: img.naturalWidth,
                height: img.naturalHeight,
            });
            x += img.naturalWidth;
        }
    }

    /**
     * Builds cached snowflake shape textures: a soft round flake, a six-arm
     * crystal, a soft cluster, and a small four-arm sparkle.
     */
    private _createSnowSprites(): void {
        this.snowSprites = [];
        if (typeof document === 'undefined') {
            return;
        }
        const size = 64;
        const center = size / 2;
        const makeCanvas = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            return [canvas, canvas.getContext('2d')!];
        };
        const drawSoftDot = (
            ctx: CanvasRenderingContext2D,
            x: number,
            y: number,
            radius: number,
            alpha: number,
        ): void => {
            const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
            grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
            grad.addColorStop(0.55, `rgba(255, 255, 255, ${alpha * 0.9})`);
            grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fill();
        };
        const drawSpokes = (
            ctx: CanvasRenderingContext2D,
            arms: number,
            radius: number,
            lineWidth: number,
        ): void => {
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
            ctx.lineWidth = lineWidth;
            ctx.lineCap = 'round';
            for (let i = 0; i < arms; i++) {
                const angle = (Math.PI * 2 * i) / arms;
                ctx.beginPath();
                ctx.moveTo(center, center);
                ctx.lineTo(center + Math.cos(angle) * radius, center + Math.sin(angle) * radius);
                ctx.stroke();
            }
        };

        // 0: soft blurred round flake.
        const [softCanvas, softCtx] = makeCanvas();
        drawSoftDot(softCtx, center, center, 22, 0.95);
        this.snowSprites.push(softCanvas);

        // 1: six-arm crystal.
        const [crystalCanvas, crystalCtx] = makeCanvas();
        drawSpokes(crystalCtx, 6, 24, 3.0);
        crystalCtx.fillStyle = 'rgba(255, 255, 255, 0.98)';
        crystalCtx.beginPath();
        crystalCtx.arc(center, center, 3.6, 0, Math.PI * 2);
        crystalCtx.fill();
        this.snowSprites.push(crystalCanvas);

        // 2: soft cluster of overlapping blobs.
        const [clusterCanvas, clusterCtx] = makeCanvas();
        drawSoftDot(clusterCtx, center - 4, center + 2, 15, 0.9);
        drawSoftDot(clusterCtx, center + 9, center - 4, 11, 0.8);
        drawSoftDot(clusterCtx, center + 2, center + 10, 9, 0.75);
        this.snowSprites.push(clusterCanvas);

        // 3: four-arm sparkle.
        const [sparkleCanvas, sparkleCtx] = makeCanvas();
        drawSpokes(sparkleCtx, 4, 23, 2.7);
        drawSoftDot(sparkleCtx, center, center, 10, 0.88);
        this.snowSprites.push(sparkleCanvas);
    }

    /**
     * Rebuilds gently falling snowflakes across the visible world.
     *
     * @param worldW    - visible world width
     * @param topWorldY - top visible world Y (spawn range starts here)
     */
    private _rebuildSnow(worldW: number, topWorldY: number): void {
        this.snowflakes = [];
        if (worldW <= 0) {
            return;
        }
        if (this.snowSprites.length === 0) {
            this._createSnowSprites();
        }
        const count = Math.min(
            MAX_SNOWFLAKES,
            Math.max(MIN_SNOWFLAKES, Math.round(worldW * SNOWFLAKE_DENSITY)),
        );
        for (let i = 0; i < count; i++) {
            const roll = Math.random();
            const sprite = roll < 0.36 ? 0 : roll < 0.64 ? 1 : roll < 0.82 ? 2 : 3;
            const depth = 0.55 + Math.random() * 0.8;
            const baseRadius = sprite === 0 ? 1.0 : 1.25;
            const radius = baseRadius * (1.15 + Math.random() * 2.5) * depth;
            let alpha = 0.7 + Math.random() * 0.28;
            if (sprite === 0 && radius > 2.6) {
                alpha *= 0.78;
            }
            const spinny = sprite === 1 || sprite === 3;
            this.snowflakes.push({
                x: Math.random() * worldW,
                y: topWorldY + Math.random() * (WORLD_HEIGHT - topWorldY),
                vy: (0.022 + radius * 0.009 + Math.random() * 0.012) * (0.8 + depth * 0.35),
                vx: 0.003 + Math.random() * 0.012,
                sway: 0.004 + Math.random() * 0.012,
                phase: Math.random() * Math.PI * 2,
                phaseSpeed: 0.001 + Math.random() * 0.0025,
                radius,
                alpha,
                sprite,
                rotation: Math.random() * Math.PI * 2,
                rotationSpeed: spinny
                    ? (Math.random() - 0.5) * 0.004
                    : (Math.random() - 0.5) * 0.0015,
            });
        }
    }

    /**
     * Spawns a bird just outside one horizontal edge of the sky.
     *
     * @param layout  - current layout
     * @param canvasW - canvas width in px
     * @param canvasH - canvas height in px
     */
    private _spawnBird(layout: SceneLayout, canvasW: number, canvasH: number): void {
        const direction: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
        const size = (9 + Math.random() * 6) * layout.scale;
        const margin = size * 6;
        const skyHeight = Math.max(
            size * 4,
            (BIRD_SKY_BOTTOM_WORLD_Y - layout.topWorldY) * layout.scale,
        );
        this.birds.push({
            x: direction === 1 ? -margin : canvasW + margin,
            y: (0.12 + Math.random() * 0.66) * Math.min(skyHeight, canvasH),
            vx: direction * (0.09 + Math.random() * 0.065) * layout.scale,
            vy: (Math.random() - 0.5) * 0.02 * layout.scale,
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
        this.lastCarIndex = -1;
        this.particles = [];
        this.snowflakes = [];
        this.streetBlocks = [];
        this.streetWorldWidth = -1;
        this.blockDeck = [];
        this.lastBlockIndex = -1;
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
        if (layout.scale <= 0) {
            return;
        }
        this._ensureWorldLayout(layout);
        const travel = this._getTravel(layout, canvasW);
        if (travel <= 0) {
            return;
        }

        for (const flake of this.snowflakes) {
            flake.phase += flake.phaseSpeed * frameDelta;
            flake.rotation += flake.rotationSpeed * frameDelta;
            flake.x += (
                flake.vx +
                Math.cos(flake.phase) * flake.sway +
                Math.cos(flake.phase * 0.43 + 1.1) * flake.sway * 0.35
            ) * frameDelta;
            flake.y += flake.vy * frameDelta;
            if (flake.y > WORLD_HEIGHT + flake.radius) {
                flake.y = layout.topWorldY - flake.radius;
                flake.x = Math.random() * layout.worldW;
            }
            if (flake.x < -flake.radius) {
                flake.x += layout.worldW + flake.radius * 2;
            } else if (flake.x > layout.worldW + flake.radius) {
                flake.x -= layout.worldW + flake.radius * 2;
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

        const trackHalf = TRACK_HALF_WIDTH_WORLD * layout.scale;
        const meetDistance = MEET_DISTANCE_WORLD * layout.scale;
        const response = Math.min(1, frameDelta / SPEED_RESPONSE_MS);
        const centerXs = this.cars.map((car) => car.direction === 1
            ? -trackHalf + car.progress * travel
            : canvasW + trackHalf - car.progress * travel);

        for (let i = this.cars.length - 1; i >= 0; i--) {
            const car = this.cars[i];
            let meetFactor = 1;
            let followFactor = 1;
            if (meetDistance > 0) {
                for (let j = 0; j < this.cars.length; j++) {
                    if (j === i || j >= this.cars.length) {
                        continue;
                    }
                    const other = this.cars[j];
                    if (other.lane === car.lane) {
                        const gapWorld = ((other.progress - car.progress) * travel) / layout.scale;
                        if (gapWorld > 0 && gapWorld < FOLLOW_DISTANCE_WORLD) {
                            const factor = FOLLOW_MIN_FACTOR +
                                (1 - FOLLOW_MIN_FACTOR) * (gapWorld / FOLLOW_DISTANCE_WORLD);
                            followFactor = Math.min(followFactor, factor);
                        }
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
            const slowFactor = Math.min(meetFactor, followFactor);
            const targetFactor = variation * slowFactor;
            car.speedFactor += (targetFactor - car.speedFactor) * response;
            const brakeTarget = slowFactor < 0.999
                ? Math.min(1, (1 - slowFactor) / (1 - MEET_SLOW_FACTOR))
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
     * Draws one rolling hill layer as a filled sine-wave silhouette, plus an
     * irregular snow cap covering the upper part of the hills.
     *
     * @param ctx        - canvas context
     * @param layout     - current layout
     * @param base       - hill baseline in world units
     * @param baseAmp    - base height in world units
     * @param waves      - wave components added to the silhouette
     * @param color      - base hill fill color
     * @param snowRgb    - "r, g, b" snow-cap color components
     * @param snowPhase  - phase offset for the snowline shape
     */
    private _drawHillLayer(
        ctx: CanvasRenderingContext2D,
        layout: SceneLayout,
        base: number,
        baseAmp: number,
        waves: readonly { amp: number; period: number; phase: number }[],
        color: string,
        snowRgb: string,
        snowPhase: number,
    ): void {
        const scale = layout.scale;
        const offsetY = layout.offsetY;
        const worldW = layout.worldW;
        const step = 8;
        const points: { x: number; y: number; localH: number }[] = [];
        for (let x = 0; x <= worldW + step; x += step) {
            const wx = Math.min(x, worldW);
            let h = baseAmp;
            for (const wave of waves) {
                h += wave.amp * Math.sin((Math.PI * 2 * wx) / wave.period + wave.phase);
            }
            const topY = base - h;
            points.push({ x: wx, y: topY, localH: Math.max(0, LAWN_TOP_Y - topY) });
        }

        ctx.beginPath();
        for (let i = 0; i < points.length; i++) {
            const p = points[i];
            if (i === 0) {
                ctx.moveTo(p.x * scale, p.y * scale + offsetY);
            } else {
                ctx.lineTo(p.x * scale, p.y * scale + offsetY);
            }
        }
        ctx.lineTo(worldW * scale, LAWN_TOP_Y * scale + offsetY);
        ctx.lineTo(0, LAWN_TOP_Y * scale + offsetY);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();

        const maxX = points[points.length - 1].x;
        const fineStep = 2.5;
        for (let x = 0; x < maxX; x += fineStep) {
            const x1 = Math.min(x + fineStep, maxX);
            const xm = (x + x1) / 2;
            let h = baseAmp;
            for (const wave of waves) {
                h += wave.amp * Math.sin((Math.PI * 2 * xm) / wave.period + wave.phase);
            }
            const topY = base - h;
            const localH = LAWN_TOP_Y - topY;
            if (localH <= 3) {
                continue;
            }
            const ratio = 0.3 +
                0.09 * Math.sin(xm / 75 + snowPhase) +
                0.08 * Math.sin(xm / 29 + snowPhase * 1.7) +
                0.065 * Math.sin(xm / 13 + snowPhase * 2.3) +
                0.05 * Math.sin(xm / 6.1 + snowPhase * 3.1) +
                0.035 * Math.sin(xm / 2.7 + snowPhase * 4.3) +
                0.02 * Math.sin(xm / 1.3 + snowPhase * 5.1);
            const clampedRatio = Math.max(0.08, Math.min(0.58, ratio));
            const depth = Math.max(1.5, localH * clampedRatio);
            const grad = ctx.createLinearGradient(
                0,
                topY * scale + offsetY,
                0,
                (topY + depth) * scale + offsetY,
            );
            grad.addColorStop(0, `rgba(${snowRgb}, 0.96)`);
            grad.addColorStop(0.3, `rgba(${snowRgb}, 0.78)`);
            grad.addColorStop(0.6, `rgba(${snowRgb}, 0.4)`);
            grad.addColorStop(0.85, `rgba(${snowRgb}, 0.12)`);
            grad.addColorStop(1, `rgba(${snowRgb}, 0)`);
            ctx.fillStyle = grad;
            ctx.fillRect(
                x * scale,
                topY * scale + offsetY,
                (x1 - x) * scale + 0.7,
                depth * scale,
            );
        }
    }

    /**
     * Draws the flat sky and layered hills.
     *
     * @param ctx    - canvas context
     * @param layout - current layout
     */
    private _drawSkyBackdrop(ctx: CanvasRenderingContext2D, layout: SceneLayout): void {
        const canvasW = this.canvas.width;
        const canvasH = this.canvas.height;
        if (
            this.skyCacheCanvas === null ||
            this.skyCacheW !== canvasW ||
            this.skyCacheH !== canvasH
        ) {
            const cache = document.createElement('canvas');
            cache.width = canvasW;
            cache.height = canvasH;
            const cacheCtx = cache.getContext('2d')!;
            this._renderSkyBackdrop(cacheCtx, layout, canvasW, canvasH);
            this.skyCacheCanvas = cache;
            this.skyCacheW = canvasW;
            this.skyCacheH = canvasH;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(this.skyCacheCanvas, 0, 0);
    }

    /**
     * Renders the static sky and snow-capped hills into the backdrop cache.
     *
     * @param ctx     - target context
     * @param layout  - current layout
     * @param canvasW - canvas width in px
     * @param canvasH - canvas height in px
     */
    private _renderSkyBackdrop(
        ctx: CanvasRenderingContext2D,
        layout: SceneLayout,
        canvasW: number,
        canvasH: number,
    ): void {
        ctx.fillStyle = SKY_COLOR;
        ctx.fillRect(0, 0, canvasW, canvasH);

        this._drawHillLayer(
            ctx, layout, 1050, 230,
            [
                { amp: 85, period: 1150, phase: 0.4 },
                { amp: 45, period: 520, phase: 1.2 },
                { amp: 18, period: 260, phase: 2.2 },
            ],
            HILL_FAR_COLOR,
            '232, 245, 252',
            0.6,
        );
        this._drawHillLayer(
            ctx, layout, 1065, 170,
            [
                { amp: 70, period: 820, phase: 2.1 },
                { amp: 38, period: 410, phase: 0.3 },
                { amp: 15, period: 205, phase: 1.4 },
            ],
            HILL_NEAR_COLOR,
            '248, 252, 255',
            2.1,
        );
    }

    /**
     * Draws the repeating building blocks together with the procedural
     * lawn, picket fence, sidewalk, two-lane street, curbs, and bottom grass.
     *
     * @param ctx    - canvas context
     * @param layout - current layout
     */
    private _drawStreet(ctx: CanvasRenderingContext2D, layout: SceneLayout): void {
        const scale = layout.scale;
        const worldW = layout.worldW;
        ctx.save();
        ctx.translate(0, layout.offsetY);
        const fill = (x: number, y: number, w: number, h: number, color: string) => {
            ctx.fillStyle = color;
            ctx.fillRect(x * scale, y * scale, w * scale, h * scale);
        };

        ctx.imageSmoothingEnabled = true;
        for (const block of this.streetBlocks) {
            const drawX = block.x * scale;
            const drawY = (BUILDING_BASE_Y - block.height) * scale;
            const drawW = block.width * scale;
            const drawH = block.height * scale;
            ctx.drawImage(block.img, drawX, drawY, drawW, drawH);
            if (block.snowImg) {
                ctx.drawImage(block.snowImg, drawX, drawY, drawW, drawH);
            }
        }

        fill(0, LAWN_TOP_Y, worldW, LAWN_BOTTOM_Y - LAWN_TOP_Y, SNOW_GROUND_COLOR);
        fill(0, LAWN_DARK_TOP_Y, worldW, LAWN_BOTTOM_Y - LAWN_DARK_TOP_Y, SNOW_SHADE_COLOR);

        fill(0, FENCE_RAIL_TOP_A, worldW, FENCE_RAIL_HEIGHT, FENCE_COLOR);
        fill(0, FENCE_RAIL_TOP_B, worldW, FENCE_RAIL_HEIGHT, FENCE_COLOR);

        const radius = (FENCE_PICKET_WIDTH / 2) * scale;
        const picketTop = FENCE_TOP_Y * scale;
        const picketBottom = FENCE_BOTTOM_Y * scale;
        ctx.fillStyle = FENCE_COLOR;
        for (let x = -FENCE_PICKET_PERIOD; x < worldW + FENCE_PICKET_PERIOD; x += FENCE_PICKET_PERIOD) {
            const left = x * scale;
            const right = (x + FENCE_PICKET_WIDTH) * scale;
            ctx.beginPath();
            ctx.moveTo(left, picketBottom);
            ctx.lineTo(left, picketTop + radius);
            ctx.arc(left + radius, picketTop + radius, radius, Math.PI, 0);
            ctx.lineTo(right, picketBottom);
            ctx.closePath();
            ctx.fill();
        }

        fill(0, LAWN_BOTTOM_Y, worldW, SIDEWALK_BOTTOM_Y - LAWN_BOTTOM_Y, SNOW_SIDEWALK_COLOR);
        fill(0, STREET_TOP_Y, worldW, STREET_BOTTOM_Y - STREET_TOP_Y, STREET_COLOR);

        const slushCenterY = STREET_DASH_TOP_Y + STREET_DASH_HEIGHT / 2;
        ctx.beginPath();
        for (let x = 0; x <= worldW + 8; x += 8) {
            const wx = Math.min(x, worldW);
            const half = 2.4 + 1.3 * Math.sin(wx / 37 + 0.6) + 0.7 * Math.sin(wx / 15 + 2.0);
            ctx.lineTo(wx * scale, (slushCenterY - Math.max(0.4, half)) * scale);
        }
        for (let x = worldW; x >= 0; x -= 8) {
            const half = 2.4 + 1.3 * Math.sin(x / 37 + 0.6) + 0.7 * Math.sin(x / 15 + 2.0);
            ctx.lineTo(x * scale, (slushCenterY + Math.max(0.4, half)) * scale);
        }
        ctx.closePath();
        ctx.fillStyle = STREET_SLUSH_COLOR;
        ctx.fill();

        ctx.fillStyle = STREET_DASH_COLOR;
        for (let x = -STREET_DASH_PERIOD + 20; x < worldW + STREET_DASH_PERIOD; x += STREET_DASH_PERIOD) {
            ctx.fillRect(
                x * scale,
                STREET_DASH_TOP_Y * scale,
                STREET_DASH_LENGTH * scale,
                STREET_DASH_HEIGHT * scale,
            );
        }

        fill(0, STREET_BOTTOM_Y, worldW, WORLD_HEIGHT - STREET_BOTTOM_Y, SNOW_GROUND_COLOR);
        fill(0, BOTTOM_GRASS_DARK_END_Y, worldW, WORLD_HEIGHT - BOTTOM_GRASS_DARK_END_Y, SNOW_SHADE_COLOR);

        this._drawSnowBanks(ctx, layout);
        ctx.restore();
    }

    /**
     * Draws plowed snow-bank drifts along the top and bottom street edges.
     *
     * @param ctx    - canvas context
     * @param layout - current layout
     */
    private _drawSnowBanks(ctx: CanvasRenderingContext2D, layout: SceneLayout): void {
        const scale = layout.scale;
        const worldW = layout.worldW;
        const step = 6;
        const topAnchor = STREET_TOP_Y - 5;
        const topDepth = (x: number): number =>
            4.5 + 3.2 * Math.sin(x / 44 + 0.7) + 1.8 * Math.sin(x / 18 + 2.1);

        ctx.beginPath();
        ctx.moveTo(0, topAnchor * scale);
        ctx.lineTo(0, (STREET_TOP_Y + topDepth(0)) * scale);
        for (let x = step; x <= worldW + step; x += step) {
            const wx = Math.min(x, worldW);
            ctx.lineTo(wx * scale, (STREET_TOP_Y + topDepth(wx)) * scale);
        }
        ctx.lineTo(worldW * scale, topAnchor * scale);
        ctx.closePath();
        ctx.fillStyle = SNOW_BANK_COLOR;
        ctx.fill();

        ctx.beginPath();
        for (let x = 0; x <= worldW + step; x += step) {
            const wx = Math.min(x, worldW);
            const y = (STREET_TOP_Y + topDepth(wx) + 0.8) * scale;
            if (x === 0) {
                ctx.moveTo(wx * scale, y);
            } else {
                ctx.lineTo(wx * scale, y);
            }
        }
        ctx.strokeStyle = SNOW_BANK_SHADOW_COLOR;
        ctx.lineWidth = Math.max(1, 1.6 * scale);
        ctx.stroke();

        const bottomAnchor = STREET_BOTTOM_Y - 2;
        const bottomDepth = (x: number): number =>
            9 + 3.4 * Math.sin(x / 51 + 2.4) + 1.9 * Math.sin(x / 22 + 0.5);

        ctx.beginPath();
        ctx.moveTo(0, bottomAnchor * scale);
        ctx.lineTo(0, (STREET_BOTTOM_Y + bottomDepth(0)) * scale);
        for (let x = step; x <= worldW + step; x += step) {
            const wx = Math.min(x, worldW);
            ctx.lineTo(wx * scale, (STREET_BOTTOM_Y + bottomDepth(wx)) * scale);
        }
        ctx.lineTo(worldW * scale, bottomAnchor * scale);
        ctx.closePath();
        ctx.fillStyle = SNOW_BANK_COLOR;
        ctx.fill();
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
                (0.4 + car.speedFactor * 0.45) * layout.scale;
            ctx.save();
            ctx.translate(pose.centerX, pose.centerY + bob);
            if (this._isFlipped(car)) {
                ctx.scale(-1, 1);
            }
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(car.img, -pose.width / 2, -pose.height / 2, pose.width, pose.height);
            if (car.snowImg) {
                ctx.drawImage(car.snowImg, -pose.width / 2, -pose.height / 2, pose.width, pose.height);
            }

            if (car.wheels.length > 0) {
                for (const wheel of car.wheels) {
                    const wx = -pose.width / 2 + wheel.x * pose.width;
                    const wy = -pose.height / 2 + wheel.y * pose.height;
                    const radius = wheel.r * pose.width;
                    const hubRadius = wheel.hub * pose.width;
                    const wheelAngle = car.facesLeft ? -car.wheelAngle : car.wheelAngle;
                    this._drawWheel(ctx, wx, wy, radius, hubRadius, wheelAngle);
                }
            }

            if (car.brake > 0.02) {
                const alpha = Math.min(1, car.brake);
                const lightX = (car.facesLeft ? 1 : -1) * pose.width * 0.44;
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
     * Called every frame: paints the sky backdrop, birds, street, particles,
     * then the far lane, then the near lane.
     */
    render(): void {
        const ctx = this.ctx;
        const canvasW = this.canvas.width;
        const canvasH = this.canvas.height;
        const layout = this._getLayout(canvasW, canvasH);
        if (layout.scale <= 0) {
            return;
        }
        this._ensureWorldLayout(layout);
        const travel = this._getTravel(layout, canvasW);

        this._drawSkyBackdrop(ctx, layout);
        this._drawBirds(ctx);
        this._drawStreet(ctx, layout);
        this._drawParticles(ctx);
        this._drawLane(ctx, 'upper', layout, canvasW, travel);
        this._drawLane(ctx, 'lower', layout, canvasW, travel);
        this._drawSnowflakes(ctx, layout);
    }

    /**
     * Draws all falling snowflakes in the foreground.
     *
     * @param ctx    - canvas context
     * @param layout - current layout
     */
    private _drawSnowflakes(ctx: CanvasRenderingContext2D, layout: SceneLayout): void {
        const scale = layout.scale;
        if (this.snowSprites.length === 0) {
            return;
        }
        for (const flake of this.snowflakes) {
            const sprite = this.snowSprites[flake.sprite % this.snowSprites.length];
            const drawSize = flake.radius * 2.667 * scale;
            if (!sprite || drawSize < 0.4) {
                continue;
            }
            ctx.save();
            ctx.globalAlpha = flake.alpha;
            ctx.translate(flake.x * scale, flake.y * scale + layout.offsetY);
            ctx.rotate(flake.rotation);
            ctx.drawImage(sprite, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
            ctx.restore();
        }
    }

    /**
     * Called when the sidebar/canvas is resized.
     */
    resize(width: number, height: number): void {
        this.canvas.width = width;
        this.canvas.height = height;
        this.streetWorldWidth = -1;
        this.streetBlocks = [];
        this.snowflakes = [];
        this.skyCacheCanvas = null;
        this.skyCacheW = 0;
        this.skyCacheH = 0;
    }

    /**
     * Full cleanup: stops the animation loop and resets all state.
     */
    dispose(): void {
        this.disposed = true;
        this.stop();
        this.loadedCars = [];
        this.loadedBlocks = [];
        this.streetBlocks = [];
        this.streetWorldWidth = -1;
        this.blockDeck = [];
        this.lastBlockIndex = -1;
        this.cars = [];
        this.carDeck = [];
        this.particles = [];
        this.snowflakes = [];
        this.snowSprites = [];
        this.skyCacheCanvas = null;
        this.skyCacheW = 0;
        this.skyCacheH = 0;
        this.loadedBlockSnows = [];
        this.lastCarIndex = -1;
        this.birds = [];
        this.ready = false;
    }
}
