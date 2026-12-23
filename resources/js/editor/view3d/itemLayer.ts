import type { Object3D, Raycaster } from 'three';
import {
    Box3,
    BoxGeometry,
    Group,
    MathUtils,
    Matrix4,
    Mesh,
    Vector3,
} from 'three';
import type { HomeDocuments } from '../model/documents.ts';
import { bottomOf } from '../model/itemHeight.ts';
import type { Item } from '../model/items.ts';
import type { LibraryModel } from '../model/library.ts';
import { millimetresToMetres } from '../model/units.ts';
import type { SceneLayer } from './layer.ts';
import type { Materials } from './materials.ts';
import type { ModelFiles } from './modelFiles.ts';

/** Where a ray meets an item first, in metres. */
export type ItemRayHit = { id: string; point: Vector3; distance: number };

export type ItemLayer = SceneLayer & {
    /** A model file has arrived. */
    showLoaded: () => void;
    pick: (ray: Raycaster) => ItemRayHit | undefined;
};

type Shown = {
    item: Item;
    /** At the place of the item, on its lowest point, and turned like it. */
    stand: Group;
    /** The model at the size of the item, or a box while there is none. */
    body: Object3D;
    shape: Object3D | undefined;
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
    library: readonly LibraryModel[],
): ItemLayer {
    const object = new Group();
    const box = new BoxGeometry().translate(0, 0.5, 0);
    const models = new Map(library.map((model) => [model.id, model]));
    let shown = new Map<string, Shown>();
    let last: HomeDocuments | undefined;

    const createBody = (shape: Object3D | undefined) => {
        if (shape) {
            return shape.clone();
        }

        const body = new Mesh(box, materials.placeholder);

        body.castShadow = true;
        body.receiveShadow = true;

        return body;
    };

    const show = (item: Item, bottom: number, before?: Shown): Shown => {
        const shape = files.get(item.libraryModelId);
        const model = models.get(item.libraryModelId);
        const stand = before?.stand ?? new Group();
        const isSame =
            before?.shape === shape &&
            before?.item.libraryModelId === item.libraryModelId;
        const body = before && isSame ? before.body : createBody(shape);

        if (body !== before?.body) {
            before?.body.removeFromParent();
            stand.add(body);
        }

        stand.name = item.id;
        body.scale.copy(sizeOf(item));

        // The file has the default size of the model.
        if (shape && model) {
            body.scale.divide(sizeOf({ ...item, ...pickSize(model) }));
        }

        standLike(stand, item, bottom);

        return { item, stand, body, shape };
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

        before.forEach(({ stand }) => stand.removeFromParent());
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

                return hit ? [{ ...hit, body: one.body }] : [];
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
            box.dispose();
        },
    };
}

function pickSize({ width, depth, height }: LibraryModel) {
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
