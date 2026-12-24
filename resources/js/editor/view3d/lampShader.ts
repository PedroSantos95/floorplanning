import type { Object3D, WebGLProgramParametersWithUniforms } from 'three';
import {
    DataTexture,
    FloatType,
    Mesh,
    MeshStandardMaterial,
    RGBAFormat,
    ShaderChunk,
    Vector4,
} from 'three';
import { LAMP_DIRECTIONS, LAMP_WALL_NUMBERS } from '../model/lampWalls.ts';
import { LAMP_CONE, LAMP_EDGE } from './lighting.ts';

/**
 * How many lamps give light at once. The numbers of the others are not sent to
 * the graphics card. More than this need more uniforms than every card has.
 */
export const MOST_LAMPS = 32;

/** The cone of a lamp that shines to all sides. */
export const NO_CONE = -2;

export type LampShader = {
    /** The number of lamps in use. */
    readonly count: { value: number };
    /** Where the bulb is in the scene, and in `w` how far it shines. */
    readonly places: readonly Vector4[];
    /** The colour times the strength, and in `w` the cosine of its cone. */
    readonly lights: readonly Vector4[];
    /** What the walls leave, see `model/lampWalls.ts`, in metres. */
    readonly walls: DataTexture;
    /** Let everything in an object show the light. Again after a change. */
    applyTo: (object: Object3D) => void;
    dispose: () => void;
};

/**
 * Light of many lamps without a light of Three.js for each. Another number of
 * those compiles every shader again, and that stops the view for a moment. Here
 * the number is only a value. The light is worked out like that of a `PointLight`
 * or a `SpotLight`, so a lamp can change from one to the other unseen.
 */
export function createLampShader(): LampShader {
    const vectors = () =>
        Array.from({ length: MOST_LAMPS }, () => new Vector4());
    const count = { value: 0 };
    const places = vectors();
    const lights = vectors();
    const walls = new DataTexture(
        new Float32Array(LAMP_DIRECTIONS * MOST_LAMPS * LAMP_WALL_NUMBERS),
        LAMP_DIRECTIONS,
        MOST_LAMPS,
        RGBAFormat,
        FloatType,
    );

    walls.needsUpdate = true;

    const uniforms = {
        lampCount: count,
        lampPlaces: { value: places },
        lampLights: { value: lights },
        lampWalls: { value: walls },
    };

    const addLamps = (shader: WebGLProgramParametersWithUniforms) => {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = shader.fragmentShader
            .replace('void main() {', `${DECLARATIONS}\nvoid main() {`)
            .replace('#include <lights_fragment_begin>', LIGHTS);
    };

    return {
        count,
        places,
        lights,
        walls,
        applyTo(object) {
            object.traverse((part) => {
                if (!(part instanceof Mesh)) {
                    return;
                }

                for (const material of [part.material].flat()) {
                    if (material instanceof MeshStandardMaterial) {
                        material.onBeforeCompile = addLamps;
                    }
                }
            });
        },
        dispose: () => walls.dispose(),
    };
}

/** How far light reaches into a wall, so that no line shows, in metres. */
const INTO_WALL = 0.03;

const DECLARATIONS = /* glsl */ `
uniform int lampCount;
uniform vec4 lampPlaces[ ${MOST_LAMPS} ];
uniform vec4 lampLights[ ${MOST_LAMPS} ];
uniform highp sampler2D lampWalls;

float passesWalls( const in vec4 wall, const in float away, const in float slope ) {
    bool isBefore = away < wall.x + ${INTO_WALL};
    bool isThroughGap = slope > wall.y && slope < wall.z && away < wall.w + ${INTO_WALL};

    return isBefore || isThroughGap ? 1.0 : 0.0;
}

float lampReaches( const in int lamp, const in vec3 from ) {
    float away = length( from.xz );
    float slope = from.y / max( away, 0.001 );
    float turn = atan( from.z, from.x ) * ${(LAMP_DIRECTIONS / (2 * Math.PI)).toFixed(6)};
    int at = int( floor( turn ) );
    vec4 before = texelFetch( lampWalls, ivec2( at & ${LAMP_DIRECTIONS - 1}, lamp ), 0 );
    vec4 after = texelFetch( lampWalls, ivec2( ( at + 1 ) & ${LAMP_DIRECTIONS - 1}, lamp ), 0 );

    return mix( passesWalls( before, away, slope ), passesWalls( after, away, slope ), fract( turn ) );
}
`;

/**
 * The lights of Three.js, without working out one that is off, such as a lamp
 * with shadows that is not in use. Then the lamps.
 */
const LIGHTS = /* glsl */ `
${ShaderChunk.lights_fragment_begin.replaceAll(
    'RE_Direct( directLight,',
    'if ( directLight.visible ) RE_Direct( directLight,',
)}

#ifdef RE_Direct
{
    vec3 lampPoint = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;

    for ( int i = 0; i < lampCount; i ++ ) {
        vec3 from = lampPoint - lampPlaces[ i ].xyz;
        float away = length( from );
        float reach = lampPlaces[ i ].w;

        if ( away >= reach ) continue;

        directLight.direction = ( viewMatrix * vec4( - from / max( away, 0.0001 ), 0.0 ) ).xyz;

        if ( dot( geometryNormal, directLight.direction ) <= 0.0 ) continue;

        float cone = lampLights[ i ].w;
        float share = cone > -1.0 ? smoothstep( cone, ${Math.cos(LAMP_CONE * (1 - LAMP_EDGE)).toFixed(6)}, - from.y / max( away, 0.0001 ) ) : 1.0;

        if ( share <= 0.0 ) continue;

        share *= lampReaches( i, from );

        if ( share <= 0.0 ) continue;

        float end = saturate( 1.0 - pow4( away / reach ) );

        directLight.color = lampLights[ i ].rgb * share * end * end / max( away * away, 0.01 );
        directLight.visible = true;

        RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    }
}
#endif
`;
