import { DoubleSide, MeshBasicMaterial, MeshStandardMaterial } from 'three';

export type Materials = ReturnType<typeof createMaterials>;

/**
 * For everything that throws a shadow. By default only the side away from the
 * sun does, and then light gets through where two shapes touch.
 */
export const THROWS_SHADOW = { shadowSide: DoubleSide } as const;

/** The materials of the scene, each made once and shared. */
export function createMaterials() {
    return {
        wall: new MeshStandardMaterial({
            ...THROWS_SHADOW,
            color: 0xf1efea,
            roughness: 0.95,
        }),
        floor: new MeshStandardMaterial({ color: 0xcbb89c, roughness: 0.9 }),
        // Seen from below only. The scene turns the writing on while someone
        // walks. Until then it cannot be seen from anywhere.
        ceiling: new MeshStandardMaterial({
            color: 0xf7f6f3,
            roughness: 1,
            colorWrite: false,
            depthWrite: false,
        }),
        // Only there to throw a shadow.
        roof: new MeshBasicMaterial({
            ...THROWS_SHADOW,
            colorWrite: false,
            depthWrite: false,
        }),
        // Nothing lies below the ground, so everything may be drawn over it.
        // That way it cannot flicker with the floors at the same height.
        ground: new MeshStandardMaterial({
            color: 0xa3aa9b,
            roughness: 1,
            depthWrite: false,
        }),
        leaf: new MeshStandardMaterial({
            ...THROWS_SHADOW,
            color: 0xa9825a,
            roughness: 0.7,
        }),
        frame: new MeshStandardMaterial({
            ...THROWS_SHADOW,
            color: 0x59626c,
            roughness: 0.6,
        }),
        // Stands in for furniture whose model is not there.
        placeholder: new MeshStandardMaterial({
            ...THROWS_SHADOW,
            color: 0xb9c0c7,
            roughness: 0.9,
        }),
        pane: new MeshStandardMaterial({
            color: 0x9fd0ea,
            roughness: 0.1,
            transparent: true,
            opacity: 0.35,
            depthWrite: false,
        }),
    };
}
