import type { Object3D } from 'three';
import type { HomeDocuments } from '../model/documents.ts';
import type { Materials } from './materials.ts';

/**
 * One kind of thing in the 3D scene, such as the walls. It is told when the
 * home has changed and replaces only what looks different.
 */
export type SceneLayer = {
    readonly object: Object3D;
    update: (documents: HomeDocuments) => void;
    /** Release the geometry it made. The materials belong to the scene. */
    dispose: () => void;
};

export type CreateLayer = (materials: Materials) => SceneLayer;
