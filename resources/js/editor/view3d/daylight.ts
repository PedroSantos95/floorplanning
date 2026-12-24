import type { Camera, WebGLRenderer } from 'three';
import {
    Box3,
    CircleGeometry,
    Color,
    DirectionalLight,
    Group,
    HemisphereLight,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    PCFShadowMap,
    Vector3,
} from 'three';
import type { Sun } from '../model/sun.ts';
import { sunDirection, sunPosition } from '../model/sun.ts';
import {
    BOUNCE,
    EXPOSURE,
    lightingAt,
    SHADES,
    SUN_WITHOUT_SHADOWS,
    TONE_MAPPING,
} from './lighting.ts';

/** Pixels on each side of the shadow map. */
const SHADOW_PIXELS = 4096;

/** Room around the home on the shadow map, in metres. */
const SHADOW_MARGIN = 0.1;

/** The shadow of a low sun is drawn on the ground up to here, in metres. */
const LONGEST_SHADOW = 500;

/**
 * How far a surface looks for its shadow in front of itself, in pixels of the
 * shadow map. Too little gives stripes, too much lets light in at corners.
 */
const SHADOW_OFFSET = 2;

/** The size of the sun as a share of its distance. A little too large. */
const DISC = 0.018;

export type Daylight = {
    readonly object: Group;
    /** The colour of the sky right now. It stays the same object. */
    readonly sky: Color;
    /** Move the sun. */
    setSun: (sun: Sun) => void;
    /**
     * Something that throws a shadow has come, changed or gone. Nothing
     * updates the shadows by itself.
     */
    setContent: (content: Box3) => void;
    setShadows: (shown: boolean) => void;
    /**
     * Decide whether the next frame draws new shadows. While the sun moves they
     * come every second time, because everything is drawn once more for them.
     *
     * @returns whether they are still to come, so another frame is needed.
     */
    prepareShadows: () => boolean;
    /** Keep the sun in the sky far behind everything, before a frame. */
    follow: (camera: Camera, distance: number) => void;
    dispose: () => void;
};

/**
 * The sun and the soft light of the sky. The shadows are drawn only when the
 * sun or the home has changed, so they stand still while the camera moves.
 */
export function createDaylight(
    renderer: Pick<WebGLRenderer, 'shadowMap'> & {
        toneMapping: WebGLRenderer['toneMapping'];
        toneMappingExposure: number;
    },
): Daylight {
    const object = new Group();
    const sky = new Color();
    const sun = new DirectionalLight();
    const fill = new HemisphereLight();
    const shades = SHADES.map(({ from }) => {
        const light = new DirectionalLight();

        light.position.fromArray(from);

        return light;
    });
    const disc = new Mesh(
        new CircleGeometry(1, 48),
        new MeshBasicMaterial({
            fog: false,
            toneMapped: false,
            depthTest: false,
            depthWrite: false,
        }),
    );

    // Before the ground, so that the sun goes down behind it.
    disc.renderOrder = -2;
    object.add(sun, sun.target, fill, ...shades, disc);

    renderer.toneMapping = TONE_MAPPING;
    renderer.toneMappingExposure = EXPOSURE;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW_PIXELS, SHADOW_PIXELS);
    // Lamps have shadows too, and those must not draw these again.
    sun.shadow.autoUpdate = false;

    /** From the home to the sun, of length 1. */
    const towards = new Vector3(0, 1, 0);
    let strength = 0;
    let content = new Box3();
    let areShadowsOld = false;
    let areShadowsDue = false;
    let wereShadowsDrawn = false;

    const update = () => {
        sun.intensity = strength * (sun.castShadow ? 1 : SUN_WITHOUT_SHADOWS);

        sun.target.position.set(0, 0, 0);
        sun.position.copy(towards);

        // The sun does not reach anything from below the horizon.
        if (sun.castShadow && towards.y > 0 && !content.isEmpty()) {
            fitShadow(sun, towards, content);
            areShadowsOld = true;
        }
    };

    return {
        object,
        sky,
        setSun(next) {
            const position = sunPosition(next);
            const { x, y, up } = sunDirection(position, next.northDeg);
            const lighting = lightingAt(position.altitude);

            towards.set(x, up, y);
            sky.copy(lighting.sky);
            sun.color.copy(lighting.sun);
            disc.material.color.copy(lighting.sun);
            strength = lighting.sunStrength;
            fill.color.copy(lighting.fill);
            fill.groundColor.copy(lighting.fill).multiplyScalar(BOUNCE);
            fill.intensity = lighting.fillStrength;
            shades.forEach((light, at) => {
                light.color.copy(lighting.fill);
                light.intensity = SHADES[at].strength * lighting.fillStrength;
            });
            update();
        },
        setContent(next) {
            content = next;
            areShadowsDue = true;
            update();
        },
        setShadows(shown) {
            sun.castShadow = shown;
            areShadowsDue = true;
            update();
        },
        prepareShadows() {
            // Until then the old ones stay where they are: a shadow map keeps
            // the direction of the sun with which it was drawn.
            const waits = areShadowsOld && wereShadowsDrawn && !areShadowsDue;

            wereShadowsDrawn = areShadowsOld && !waits;

            if (wereShadowsDrawn) {
                renderer.shadowMap.needsUpdate = true;
                sun.shadow.needsUpdate = true;
                areShadowsOld = false;
                areShadowsDue = false;
            }

            return waits;
        },
        follow(camera, distance) {
            disc.visible = towards.y > -DISC;
            disc.position
                .copy(towards)
                .multiplyScalar(distance)
                .add(camera.position);
            disc.scale.setScalar(distance * DISC);
            disc.quaternion.copy(camera.quaternion);
        },
        dispose() {
            sun.dispose();
            disc.geometry.dispose();
            disc.material.dispose();
        },
    };
}

/**
 * Lay the shadow map tightly around the home as the sun sees it, so that all of
 * its detail is spent there. What lies in the shadow of the home is behind it
 * for the sun, so only the depth has to reach further, down to the ground.
 */
export function fitShadow(
    sun: DirectionalLight,
    towards: Vector3,
    content: Box3,
): void {
    const { camera } = sun.shadow;

    // Not the direction in which the sun looks, or its map could turn freely.
    camera.up.set(0, towards.y < 0.7 ? 1 : 0, towards.y < 0.7 ? 0 : 1);

    const centre = content.getCenter(new Vector3());
    const seen = content
        .clone()
        .translate(centre.clone().negate())
        .applyMatrix4(
            new Matrix4().lookAt(towards, new Vector3(), camera.up).transpose(),
        )
        .expandByScalar(SHADOW_MARGIN);

    sun.target.position.copy(centre);
    sun.position.copy(towards).multiplyScalar(seen.max.z).add(centre);
    camera.left = seen.min.x;
    camera.right = seen.max.x;
    camera.bottom = seen.min.y;
    camera.top = seen.max.y;
    camera.near = 0;
    camera.far =
        seen.max.z -
        seen.min.z +
        Math.min(LONGEST_SHADOW, content.max.y / towards.y);
    camera.updateProjectionMatrix();
    sun.shadow.normalBias =
        (SHADOW_OFFSET *
            Math.max(seen.max.x - seen.min.x, seen.max.y - seen.min.y)) /
        SHADOW_PIXELS;
}
