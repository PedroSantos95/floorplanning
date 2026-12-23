import type { Object3D } from 'three';
import type { HomeDocuments } from '../model/documents.ts';
import type { Materials } from './materials.ts';

/**
 * One kind of thing in the 3D scene, such as the walls. It is told when the
 * home has changed and replaces only what looks different.
 */
export type SceneLayer = {
    /**
     * Every mesh in it says for itself whether it throws a shadow and shows
     * those of others, with `castShadow` and `receiveShadow`.
     */
    readonly object: Object3D;
    /**
     * For what stands still and is there at once, such as walls: all of it is
     * drawn as one mesh for every material, see `merged.ts`.
     */
    readonly isMerged?: boolean;
    update: (documents: HomeDocuments) => void;
    /** Release the geometry it made. The materials belong to the scene. */
    dispose: () => void;
};

/**
 * `onChange` is for a layer that changes later than in `update`, such as when a
 * model has been loaded. It draws a frame with new shadows.
 */
export type CreateLayer = (
    materials: Materials,
    onChange: () => void,
) => SceneLayer;
