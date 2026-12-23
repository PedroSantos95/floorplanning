import { MeshStandardMaterial } from 'three';

export type Materials = ReturnType<typeof createMaterials>;

/** The materials of the scene, each made once and shared. */
export function createMaterials() {
    return {
        wall: new MeshStandardMaterial({ color: 0xf1efea, roughness: 0.95 }),
        floor: new MeshStandardMaterial({ color: 0xcbb89c, roughness: 0.9 }),
        // Nothing lies below the ground, so everything may be drawn over it.
        // That way it cannot flicker with the floors at the same height.
        ground: new MeshStandardMaterial({
            color: 0xc2c7bd,
            roughness: 1,
            depthWrite: false,
        }),
        leaf: new MeshStandardMaterial({ color: 0xa9825a, roughness: 0.7 }),
        frame: new MeshStandardMaterial({ color: 0x59626c, roughness: 0.6 }),
        pane: new MeshStandardMaterial({
            color: 0x9fd0ea,
            roughness: 0.1,
            transparent: true,
            opacity: 0.35,
            depthWrite: false,
        }),
    };
}
