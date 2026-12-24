import type { BufferGeometry, Material, Object3D, Texture } from 'three';
import { Mesh, MeshStandardMaterial, Vector2 } from 'three';
import type { ItemSize } from '../model/itemSize.ts';
import type { LightSettings } from '../model/lamps.ts';
import { lampGlow } from './lighting.ts';
import type { Materials } from './materials.ts';
import { THROWS_SHADOW } from './materials.ts';

/** What the body of an item is made from. Another value needs a new body. */
export type BodyParts = {
    /** The custom model of its product, which goes before all others. */
    custom?: BufferGeometry;
    /** The shape of its model, once that is loaded. */
    shape: Object3D | undefined;
    /** The colour of its product, when the model takes one. */
    tint: string | undefined;
    /** The photo of its product, for a box. */
    photo: Texture | undefined;
};

export type ItemBody = {
    object: Object3D;
    parts: BodyParts;
    /** It has the size of the model. Otherwise it measures one metre. */
    isModel: boolean;
    /** The item has another size, so the photo is cut in another way. */
    fit: (size: ItemSize) => void;
    /** Let the bulb and the shade of a lamp glow, or not when it is off. */
    shine: (light: LightSettings) => void;
    /** Release what was made for this item alone. */
    dispose: () => void;
};

/** The part of a model that takes the colour of a product. */
const MAIN = 'main';

/** The part of a lamp that gives light. */
const GLOW = 'glow';

/** The side faces of a box that shows a photo, when it has no colour. */
const PLAIN = '#e9e9e6';

export function createItemBody(
    parts: BodyParts,
    unitBox: BufferGeometry,
    materials: Materials,
): ItemBody {
    if (parts.custom) {
        return createPlainBody(parts, parts.custom, materials.custom);
    }

    if (parts.photo) {
        return createPhotoBox(parts, parts.photo, unitBox);
    }

    if (parts.shape) {
        return createModelBody(parts, parts.shape);
    }

    return createPlainBody(parts, unitBox, materials.placeholder);
}

/** Something of one metre whose geometry and material are shared. */
function createPlainBody(
    parts: BodyParts,
    geometry: BufferGeometry,
    material: Material,
): ItemBody {
    return {
        object: withShadows(new Mesh(geometry, material)),
        parts,
        isModel: false,
        fit: () => {},
        shine: () => {},
        dispose: () => {},
    };
}

/**
 * A clone shares its materials with all others, so what differs from item to
 * item is a copy: the part with the colour, and the part of a lamp that glows.
 */
function createModelBody(parts: BodyParts, shape: Object3D): ItemBody {
    const object = shape.clone();
    const own = new Map<Material, MeshStandardMaterial>();
    const { tint } = parts;

    const ownOf = (material: Material) => {
        const isOwn =
            material.name === GLOW ||
            (material.name === MAIN && tint !== undefined);

        if (!isOwn || !(material instanceof MeshStandardMaterial)) {
            return material;
        }

        const copy = own.get(material) ?? material.clone();

        // The colours of the library are only an example, so it takes their
        // place. A texture is multiplied by it and keeps its pattern.
        if (material.name === MAIN) {
            copy.color.set(tint!);
        }

        own.set(material, copy);

        return copy;
    };

    object.traverse((part) => {
        if (part instanceof Mesh) {
            part.material = Array.isArray(part.material)
                ? part.material.map(ownOf)
                : ownOf(part.material);
        }
    });

    return {
        object,
        parts,
        isModel: true,
        fit: () => {},
        shine(light) {
            const { colour, strength } = lampGlow(light);

            own.forEach((material) => {
                if (material.name === GLOW) {
                    material.emissive.copy(colour);
                    material.emissiveIntensity = strength;
                }
            });
        },
        dispose: () => own.forEach((material) => material.dispose()),
    };
}

/** A box with the photo on its front and on its top. */
function createPhotoBox(
    parts: BodyParts,
    photo: Texture,
    unitBox: BufferGeometry,
): ItemBody {
    const createFace = () => {
        const map = photo.clone();
        map.needsUpdate = true;

        return new MeshStandardMaterial({
            ...THROWS_SHADOW,
            map,
            roughness: 0.9,
        });
    };
    const side = new MeshStandardMaterial({
        ...THROWS_SHADOW,
        color: parts.tint ?? PLAIN,
        roughness: 0.9,
    });
    const [front, top] = [createFace(), createFace()];

    return {
        // Right, left, top, bottom, front and back, as in `BoxGeometry`.
        object: withShadows(
            new Mesh(unitBox, [side, side, top, side, front, side]),
        ),
        parts,
        isModel: false,
        fit({ width, depth, height }) {
            cover(front.map!, width / height);
            cover(top.map!, width / depth);
        },
        shine: () => {},
        dispose() {
            for (const face of [front, top]) {
                face.map!.dispose();
                face.dispose();
            }

            side.dispose();
        },
    };
}

/** Fill a face with the middle of a photo, without stretching it. */
export function cover(photo: Texture, faceRatio: number): void {
    const { width, height } = photo.image as { width: number; height: number };
    const share = faceRatio / (width / height);

    photo.repeat.set(Math.min(1, share), Math.min(1, 1 / share));
    photo.offset.copy(new Vector2(1, 1).sub(photo.repeat).multiplyScalar(0.5));
}

function withShadows(mesh: Mesh): Mesh {
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    return mesh;
}
