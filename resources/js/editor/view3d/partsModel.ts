import type { BufferGeometry } from 'three';
import {
    BoxGeometry,
    BufferAttribute,
    CatmullRomCurve3,
    CircleGeometry,
    Color,
    CylinderGeometry,
    Euler,
    ExtrudeGeometry,
    LatheGeometry,
    MathUtils,
    Matrix4,
    Quaternion,
    Shape,
    SphereGeometry,
    TubeGeometry,
    Vector2,
    Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
    mergeGeometries,
    toCreasedNormals,
} from 'three/addons/utils/BufferGeometryUtils.js';
import type { CustomModel, Part } from '../model/customModel.ts';

/*
 * Builds the custom model of a product. The list of shapes is data: a name picks
 * one of the builders below, and nothing in it is run or loaded.
 *
 * `app/Products/Parts/PartGeometry.php` works out the extent of the same shapes
 * to check them. `tests/fixtures/parts-extents.json` holds both to the same
 * answers, so change them together.
 */

/** Corners of a circle. */
const AROUND = 32;

/** The edge of something cut from a plate is rounded so far, in millimetres. */
const BEVEL = 12;

/** Sides that meet at a smaller angle than this look like one round side. */
const SMOOTH = MathUtils.degToRad(35);

const BUILDERS: Record<Part['shape'], (part: Part) => BufferGeometry[]> = {
    box: ({ size }) => [new BoxGeometry(...size)],
    rounded_box: ({ size, radius }) => [
        radius < 1
            ? new BoxGeometry(...size)
            : new RoundedBoxGeometry(...size, 3, radius),
    ],
    cylinder: ({ size }) => [
        new CylinderGeometry(0.5, 0.5, 1, AROUND).scale(...size),
    ],
    cone: ({ size, radius }) => [
        new CylinderGeometry(radius / size[0], 0.5, 1, AROUND).scale(...size),
    ],
    sphere: ({ size }) => [new SphereGeometry(0.5, 24, 16).scale(...size)],
    lathe: ({ points }) => [
        new LatheGeometry(
            points.map(([radius, height]) => new Vector2(radius, height)),
            AROUND,
        ),
    ],
    tube: buildTube,
    extrude: ({ size: [, , thickness], points }) => [
        buildPlate(points, thickness),
    ],
};

/**
 * One geometry with the colours in its corners, so that a model is one draw call
 * however many parts it has. It is one metre wide, high and deep, stands on 0 in
 * the middle and is stretched to the size of an item. So the item always has the
 * exact size of its product, also when the parts end just beside it.
 *
 * Nothing when it cannot be built. Whoever asks for it disposes it.
 */
export function buildPartsModel({
    parts,
}: Pick<CustomModel, 'parts'>): BufferGeometry | undefined {
    const pieces = parts.flatMap((part) =>
        BUILDERS[part.shape](part).map((piece) => prepare(piece, part)),
    );
    const merged = mergeGeometries(pieces);

    pieces.forEach((piece) => piece.dispose());
    merged.computeBoundingBox();

    const { min, max } = merged.boundingBox!;
    const size = max.clone().sub(min);

    if (
        ![size.x, size.y, size.z].every((side) => side > 0 && side < Infinity)
    ) {
        merged.dispose();

        return undefined;
    }

    return merged
        .translate(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2)
        .scale(1 / size.x, 1 / size.y, 1 / size.z);
}

/** A part in its place, with the same attributes as every other one. */
function prepare(
    piece: BufferGeometry,
    { position, rotation, color }: Part,
): BufferGeometry {
    const [x, y, z] = rotation.map(MathUtils.degToRad);
    const count = piece.getAttribute('position').count;
    const { r, g, b } = new Color(color);
    const colours = new Float32Array(count * 3);

    for (let at = 0; at < count; at++) {
        colours.set([r, g, b], at * 3);
    }

    piece.setAttribute('color', new BufferAttribute(colours, 3));
    piece.deleteAttribute('uv');

    if (!piece.index) {
        piece.setIndex([...Array(count).keys()]);
    }

    return piece.applyMatrix4(
        new Matrix4().compose(
            new Vector3(...position),
            new Quaternion().setFromEuler(new Euler(x, y, z, 'XYZ')),
            new Vector3(1, 1, 1),
        ),
    );
}

/** A round bar, closed at both ends. */
function buildTube({ points, radius }: Part): BufferGeometry[] {
    const line = new CatmullRomCurve3(
        points.map(([x, y, z]) => new Vector3(x, y, z)),
        false,
        'centripetal',
    );
    const sides = 10;
    const steps =
        points.length === 2 ? 1 : Math.min(96, (points.length - 1) * 10);
    const cap = (at: 0 | 1) =>
        new CircleGeometry(radius, sides).applyMatrix4(
            new Matrix4().compose(
                line.getPoint(at),
                new Quaternion().setFromUnitVectors(
                    new Vector3(0, 0, 1),
                    line.getTangent(at).multiplyScalar(at === 0 ? -1 : 1),
                ),
                new Vector3(1, 1, 1),
            ),
        );

    return [new TubeGeometry(line, steps, radius, sides), cap(0), cap(1)];
}

/**
 * A plate cut along an outline. Its edges are a little rounded inwards, which
 * keeps the outline and makes upholstery look soft.
 */
function buildPlate(points: Part['points'], thickness: number): BufferGeometry {
    const corners = points.map(([x, y]) => new Vector2(x, y));
    let area = 0;
    let around = 0;

    corners.forEach((corner, index) => {
        const next = corners[(index + 1) % corners.length];

        area += corner.cross(next) / 2;
        around += corner.distanceTo(next);
    });

    // Narrow plates have less room for it.
    const bevel = Math.min(
        BEVEL,
        thickness / 4,
        (0.3 * Math.abs(area)) / around,
    );
    const plate = new ExtrudeGeometry(new Shape(corners), {
        depth: thickness - 2 * bevel,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelOffset: -bevel,
        bevelSegments: 2,
    }).translate(0, 0, bevel - thickness / 2);
    const smooth = toCreasedNormals(plate, SMOOTH);

    if (smooth !== plate) {
        plate.dispose();
    }

    return smooth;
}
