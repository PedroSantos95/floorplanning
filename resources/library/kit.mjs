import {
    BoxGeometry,
    CatmullRomCurve3,
    CylinderGeometry,
    LatheGeometry,
    Matrix4,
    Quaternion,
    SphereGeometry,
    TubeGeometry,
    Vector2,
    Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
    mergeGeometries,
    mergeVertices,
} from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * The materials of the library. `main` is the part that takes the colour of a
 * product, and `glow` is the part of a lamp that gives light. Both names are
 * kept in the model files.
 */
const MATERIALS = {
    main: { colour: 0x8a9aa8, roughness: 0.9 },
    accent: { colour: 0xd9b382, roughness: 0.9 },
    linen: { colour: 0xf2efe9, roughness: 0.95 },
    wood: { colour: 0xb98a5a, roughness: 0.7 },
    metal: { colour: 0xb8bcc0, roughness: 0.35, metalness: 0.6 },
    dark: { colour: 0x2b2e33, roughness: 0.5 },
    glass: { colour: 0x3a444d, roughness: 0.15 },
    glow: { colour: 0xfff1d0, roughness: 0.8 },
    leaf: { colour: 0x4f7f4a, roughness: 0.8 },
    leafLight: { colour: 0x739c5a, roughness: 0.8 },
    soil: { colour: 0x4a382c, roughness: 1 },
    pot: { colour: 0xc9785a, roughness: 0.8 },
};

/**
 * Collects the shapes of one model. All lengths are in millimetres. `x` goes
 * to the right, `y` up from the floor and `z` to the front of the model. A
 * shape is placed by the middle of its underside, unless it says otherwise.
 *
 * @param {Record<string, number>} colours other colours for some materials
 */
export function createKit(colours = {}) {
    const parts = new Map();

    function add(material, geometry) {
        if (!(material in MATERIALS)) {
            throw new Error(`There is no material "${material}".`);
        }

        geometry.deleteAttribute('uv');
        geometry.clearGroups();
        parts.set(material, [
            ...(parts.get(material) ?? []),
            mergeVertices(geometry, 0.001),
        ]);
    }

    /** Lean a shape back (positive) or forward around its underside. */
    const lean = (geometry, degrees) =>
        geometry.rotateX((-degrees * Math.PI) / 180);

    return {
        /** A block. With `round`, its edges are rounded by that much. */
        box(material, [w, h, d], [x, y, z], { round = 0, back = 0 } = {}) {
            const radius = Math.min(round, w / 2, h / 2, d / 2);
            const geometry =
                radius > 0
                    ? new RoundedBoxGeometry(w, h, d, 2, radius)
                    : new BoxGeometry(w, h, d);

            geometry.translate(0, h / 2, 0);
            add(material, lean(geometry, back).translate(x, y, z));
        },

        /** An upright cylinder or cone. */
        cylinder(material, [bottom, top, h], [x, y, z], sides = 32) {
            const geometry = new CylinderGeometry(top, bottom, h, sides);

            add(material, geometry.translate(x, y + h / 2, z));
        },

        /** A cylinder between any two points. */
        rod(material, radius, from, to, sides = 12) {
            const start = new Vector3(...from);
            const along = new Vector3(...to).sub(start);
            const geometry = new CylinderGeometry(
                radius,
                radius,
                along.length(),
                sides,
            );

            geometry.applyQuaternion(
                new Quaternion().setFromUnitVectors(
                    new Vector3(0, 1, 0),
                    along.clone().normalize(),
                ),
            );
            add(
                material,
                geometry.translate(
                    ...start.addScaledVector(along, 0.5).toArray(),
                ),
            );
        },

        /** A bent tube through some points. */
        tube(material, radius, points) {
            add(
                material,
                new TubeGeometry(
                    new CatmullRomCurve3(points.map((p) => new Vector3(...p))),
                    32,
                    radius,
                    10,
                ),
            );
        },

        /**
         * A shape turned around an upright axis. The `[radius, y]` points go
         * up the outside and, for something hollow, down the inside.
         */
        turned(material, points, [x, y, z], { back = 0, sides = 40 } = {}) {
            const geometry = new LatheGeometry(
                points.map((point) => new Vector2(...point)),
                sides,
            );

            add(material, lean(geometry, back).translate(x, y, z));
        },

        /** An ellipsoid placed by its middle. */
        ball(material, [rx, ry, rz], [x, y, z]) {
            const geometry = new SphereGeometry(1, 20, 12);

            add(material, geometry.scale(rx, ry, rz).translate(x, y, z));
        },

        /**
         * A leaf from its foot to its tip. `turn` is the direction on the
         * floor and `rise` the angle above it, in degrees.
         */
        leaf(material, [length, width], [x, y, z], turn, rise) {
            const geometry = new SphereGeometry(1, 8, 8);
            const place = new Matrix4()
                .makeRotationY((turn * Math.PI) / 180)
                .multiply(new Matrix4().makeRotationX((-rise * Math.PI) / 180));

            geometry.scale(width / 2, width / 14, length / 2);
            geometry.translate(0, 0, length / 2);
            add(material, geometry.applyMatrix4(place).translate(x, y, z));
        },

        /** The finished parts, stretched to exactly the size of the model. */
        finish({ width, depth, height }) {
            const merged = [...parts].map(([name, geometries]) => ({
                name,
                ...MATERIALS[name],
                colour: colours[name] ?? MATERIALS[name].colour,
                geometry: mergeGeometries(geometries),
            }));
            const low = new Vector3(Infinity, Infinity, Infinity);
            const high = low.clone().negate();

            for (const { geometry } of merged) {
                geometry.computeBoundingBox();
                low.min(geometry.boundingBox.min);
                high.max(geometry.boundingBox.max);
            }

            const size = high.clone().sub(low);
            const scale = new Vector3(width, height, depth).divide(size);

            // More than a small correction means that the shape is wrong.
            if (scale.toArray().some((by) => by < 0.93 || by > 1.07)) {
                throw new Error(
                    `The shape measures ${size.toArray().map(Math.round).join(' × ')} mm.`,
                );
            }

            for (const { geometry } of merged) {
                geometry
                    .translate(
                        -(low.x + high.x) / 2,
                        -low.y,
                        -(low.z + high.z) / 2,
                    )
                    .scale(...scale.toArray());
            }

            return merged;
        },
    };
}
