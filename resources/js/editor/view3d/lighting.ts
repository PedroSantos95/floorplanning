import { Color, MathUtils, NeutralToneMapping } from 'three';
import type { LightColour, LightSettings } from '../model/lamps.ts';
import type { LampLight } from '../model/library.ts';

/**
 * Every strength and colour of light in the 3D view.
 *
 * Strengths are those of Three.js: a white surface that faces a directional
 * light of strength 3.14 is just white. The real sun is thousands of times
 * brighter than a lamp. Here it is pressed together so that one exposure suits
 * day and night, with this order kept: midday sun, sky by day, lamp, night.
 */
export type Lighting = {
    /** The background, and what the ground fades into. */
    sky: Color;
    sun: Color;
    sunStrength: number;
    /** The soft light from everywhere, for what the sun does not reach. */
    fill: Color;
    fillStrength: number;
};

/** Bright patches lose their brightness and not their colour. */
export const TONE_MAPPING = NeutralToneMapping;
export const EXPOSURE = 1;

/**
 * How much of the fill comes from below, back from the floor and the walls.
 * Ceilings get nothing else.
 */
export const BOUNCE = 0.9;

/**
 * Two weak lights that go up and down with the fill and throw no shadow. With
 * the fill alone all four walls of a room would look the same. They come from
 * two sides at different angles, and stand still so that a wall keeps its shade
 * while the camera turns.
 */
export const SHADES = [
    { from: [0.9, 0.5, 0.45], strength: 0.3 },
    { from: [-0.5, 0.3, -0.95], strength: 0.18 },
] as const;

/**
 * What is left of the sun without shadows. Then it shines through every roof
 * and wall, and at full strength no room would look like one.
 */
export const SUN_WITHOUT_SHADOWS = 0.35;

/** The light of a lamp, by its setting. */
const LAMP_COLOURS: Record<LightColour, number> = {
    warm: 0xffc487,
    neutral: 0xfff0dd,
    cool: 0xd3e4ff,
};

/** What an ordinary lamp at 100 percent gives, in the candela of Three.js. */
const LAMP_STRENGTH = 3.5;

/**
 * How far an ordinary lamp shines, in metres. Farther away its light would be
 * too weak to see, and what it does not reach costs nothing.
 */
const LAMP_REACH = 8;

/**
 * The light from under a closed shade: from straight down to its side, and which
 * part of that is the soft edge.
 */
export const LAMP_CONE = MathUtils.degToRad(80);
export const LAMP_EDGE = 0.3;

/** How much brighter the bulb or the shade is than a white wall in the sun. */
const GLOW = 1.1;

export type LampLighting = {
    colour: Color;
    /** For a `PointLight` or a `SpotLight`. */
    strength: number;
    /** Nothing beyond this gets light, in metres. */
    reach: number;
};

/** The light of a lamp. The model says how strong it is beside the others. */
export function lampLighting(
    { strength, colour }: LightSettings,
    { strength: ofModel }: Pick<LampLight, 'strength'>,
): LampLighting {
    const relative = (strength / 100) * ofModel;

    return {
        colour: new Color(LAMP_COLOURS[colour]),
        strength: LAMP_STRENGTH * relative,
        reach: LAMP_REACH * Math.sqrt(relative),
    };
}

/** What the bulb or the shade of a lamp shines with itself. */
export function lampGlow({ isOn, strength, colour }: LightSettings): {
    colour: Color;
    strength: number;
} {
    return {
        colour: new Color(LAMP_COLOURS[colour]),
        // The eye sees half the light as more than half as bright.
        strength: isOn ? GLOW * Math.sqrt(strength / 100) : 0,
    };
}

/** By the height of the sun in degrees. In between the values are mixed. */
const BY_ALTITUDE: readonly (Omit<Lighting, 'sky' | 'sun' | 'fill'> & {
    altitude: number;
    sky: number;
    sun: number;
    fill: number;
})[] = [
    // Night, from the end of twilight. The tone mapping takes most from dark
    // tones, and below this strength floors turn black.
    {
        altitude: -9,
        sky: 0x0c1220,
        sun: 0xff7038,
        sunStrength: 0,
        fill: 0xaab6dc,
        fillStrength: 0.7,
    },
    {
        altitude: -4,
        sky: 0x39405f,
        sun: 0xff7038,
        sunStrength: 0,
        fill: 0xb4b5d6,
        fillStrength: 0.85,
    },
    // The horizon. The sun fades in from here, so nothing jumps.
    {
        altitude: 0,
        sky: 0xd9966e,
        sun: 0xff8142,
        sunStrength: 0,
        fill: 0xd8c2c4,
        fillStrength: 1.05,
    },
    {
        altitude: 5,
        sky: 0xecc6a0,
        sun: 0xffa562,
        sunStrength: 2.4,
        fill: 0xe8dcd8,
        fillStrength: 1.6,
    },
    {
        altitude: 15,
        sky: 0xd3e0ea,
        sun: 0xffd6a6,
        sunStrength: 3.8,
        fill: 0xf2f3f7,
        fillStrength: 2.1,
    },
    // Neutral from here up to the top.
    {
        altitude: 35,
        sky: 0xc3dcef,
        sun: 0xfff8ee,
        sunStrength: 4.6,
        fill: 0xf8faff,
        fillStrength: 2.3,
    },
];

/** The light for a height of the sun, in degrees above the horizon. */
export function lightingAt(altitude: number): Lighting {
    const next = BY_ALTITUDE.findIndex((entry) => entry.altitude > altitude);
    const high = BY_ALTITUDE.at(next)!;
    const low = BY_ALTITUDE[Math.max(0, next - 1)];
    // Above the last entry both are the last one.
    const [from, to] = next === -1 ? [high, high] : [low, high];
    const share =
        from === to
            ? 0
            : MathUtils.inverseLerp(from.altitude, to.altitude, altitude);
    const mixColours = (key: 'sky' | 'sun' | 'fill') =>
        new Color(from[key]).lerp(new Color(to[key]), share);

    return {
        sky: mixColours('sky'),
        sun: mixColours('sun'),
        sunStrength: MathUtils.lerp(from.sunStrength, to.sunStrength, share),
        fill: mixColours('fill'),
        fillStrength: MathUtils.lerp(from.fillStrength, to.fillStrength, share),
    };
}
