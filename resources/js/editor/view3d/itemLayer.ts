import type { BufferGeometry, Object3D, Raycaster, Texture } from 'three';
import { Box3, BoxGeometry, Group, MathUtils, Matrix4, Vector3 } from 'three';
import type { HomeDocuments } from '../model/documents.ts';
import { bottomOf } from '../model/itemHeight.ts';
import type { Item } from '../model/items.ts';
import { lightOf } from '../model/lamps.ts';
import type { DrawnModel } from '../model/library.ts';
import { millimetresToMetres } from '../model/units.ts';
import type { BodyParts, ItemBody } from './itemBody.ts';
import { createItemBody } from './itemBody.ts';
import type { SceneLayer } from './layer.ts';
import type { Materials } from './materials.ts';
import type { ModelFiles } from './modelFiles.ts';

/** Where a ray meets an item first, in metres. */
export type ItemRayHit = { id: string; point: Vector3; distance: number };

export type ItemLayer = SceneLayer & {
    /** A model file or a photo has arrived, or the products have changed. */
    showLoaded: () => void;
    pick: (ray: Raycaster) => ItemRayHit | undefined;
};

type Shown = {
    item: Item;
    /** At the place of the item, on its lowest point, and turned like it. */
    stand: Group;
    /** The model at the size of the item, or a box while there is none. */
    body: ItemBody;
};

/** What makes an item look like its product. */
export type ItemDress = {
    tintOf: (item: Item) => string | undefined;
    /** The photo for a box, once that is loaded. */
    photoFor: (item: Item) => Texture | undefined;
    /** Its custom model, one metre wide, high and deep. */
    customFor?: (item: Item) => BufferGeometry | undefined;
};

const PLAIN: ItemDress = {
    tintOf: () => undefined,
    photoFor: () => undefined,
};

/** Put something where an item stands. Its front, `+z`, faces like the item. */
export function standLike(
    object: Object3D,
    item: Pick<Item, 'x' | 'y' | 'rotation'>,
    bottom: number,
): void {
    object.position.set(
        millimetresToMetres(item.x),
        millimetresToMetres(bottom),
        millimetresToMetres(item.y),
    );
    // Clockwise on the plan, see `model/footprint.ts`.
    object.rotation.y = -MathUtils.degToRad(item.rotation);
    object.updateMatrixWorld();
}

/** The size of an item, in metres. */
export function sizeOf({ width, depth, height }: Item): Vector3 {
    return new Vector3(width, height, depth).multiplyScalar(
        millimetresToMetres(1),
    );
}

/** Furniture and lamps. A box stands in for a model that is not there. */
export function createItemLayer(
    materials: Materials,
    files: Pick<ModelFiles, 'get'>,
    library: readonly DrawnModel[],
    { tintOf, photoFor, customFor }: ItemDress = PLAIN,
): ItemLayer {
    const object = new Group();
    const box = new BoxGeometry().translate(0, 0.5, 0);
    const models = new Map(library.map((model) => [model.id, model]));
    let shown = new Map<string, Shown>();
    let last: HomeDocuments | undefined;

    const show = (item: Item, bottom: number, before?: Shown): Shown => {
        const custom = customFor?.(item);
        const parts: BodyParts = {
            custom,
            // Its file is not needed as long as nobody sees it.
            shape: custom ? undefined : files.get(item.libraryModelId),
            tint: tintOf(item),
            photo: photoFor(item),
        };
        const model = models.get(item.libraryModelId);
        const stand = before?.stand ?? new Group();
        const isSame =
            before?.item.libraryModelId === item.libraryModelId &&
            hasSameParts(before.body.parts, parts);
        const body =
            before && isSame
                ? before.body
                : createItemBody(parts, box, materials);

        if (body !== before?.body) {
            before?.body.object.removeFromParent();
            before?.body.dispose();
            stand.add(body.object);
        }

        stand.name = item.id;
        body.fit(item);

        if (model?.light) {
            body.shine(lightOf(item));
        }

        body.object.scale.copy(sizeOf(item));

        // The file has the default size of the model.
        if (body.isModel && model) {
            body.object.scale.divide(sizeOf({ ...item, ...pickSize(model) }));
        }

        standLike(stand, item, bottom);

        return { item, stand, body };
    };

    const update = (documents: HomeDocuments) => {
        const before = shown;

        last = documents;
        shown = new Map();

        for (const item of documents.items) {
            const next = show(
                item,
                bottomOf(documents.plan, item),
                before.get(item.id),
            );

            before.delete(item.id);
            shown.set(item.id, next);
            object.add(next.stand);
        }

        before.forEach(({ stand, body }) => {
            stand.removeFromParent();
            body.dispose();
        });
    };

    return {
        object,
        update,
        showLoaded() {
            if (last) {
                update(last);
            }
        },
        pick(ray) {
            const hits = [...shown.values()].flatMap((one) => {
                const hit = hitBox(one, ray);

                return hit ? [{ ...hit, body: one.body.object }] : [];
            });

            // A box is larger than what is in it. Where several lie behind each
            // other, the real shapes decide, such as under an arc lamp.
            const exact =
                hits.length > 1
                    ? hits.flatMap(({ id, body }) => {
                          const [hit] = ray.intersectObject(body, true);

                          return hit
                              ? [
                                    {
                                        id,
                                        point: hit.point,
                                        distance: hit.distance,
                                    },
                                ]
                              : [];
                      })
                    : [];

            return nearest(exact) ?? nearest(hits);
        },
        dispose() {
            shown.forEach(({ body }) => body.dispose());
            box.dispose();
        },
    };
}

function hasSameParts(a: BodyParts, b: BodyParts): boolean {
    return (
        a.custom === b.custom &&
        a.shape === b.shape &&
        a.tint === b.tint &&
        a.photo === b.photo
    );
}

function pickSize({ width, depth, height }: DrawnModel) {
    return { width, depth, height };
}

function nearest(hits: ItemRayHit[]): ItemRayHit | undefined {
    const [hit] = hits.sort((a, b) => a.distance - b.distance);

    return hit && { id: hit.id, point: hit.point, distance: hit.distance };
}

/** Where the ray enters the box around an item. */
function hitBox({ item, stand }: Shown, { ray }: Raycaster) {
    const { x, y, z } = sizeOf(item);
    const own = ray
        .clone()
        .applyMatrix4(new Matrix4().copy(stand.matrixWorld).invert());
    const point = own
        .intersectBox(
            new Box3(
                new Vector3(-x / 2, 0, -z / 2),
                new Vector3(x / 2, y, z / 2),
            ),
            new Vector3(),
        )
        ?.applyMatrix4(stand.matrixWorld);

    return (
        point && {
            id: item.id,
            point,
            distance: point.distanceTo(ray.origin),
        }
    );
}
