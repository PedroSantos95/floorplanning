const MILLIMETRES_PER_METRE = 1000;

/**
 * Lengths are stored as whole millimetres. The 3D scene uses one unit per
 * metre, so every length passes through here on its way to Three.js.
 */
export function millimetresToMetres(millimetres: number): number {
    return millimetres / MILLIMETRES_PER_METRE;
}

/** Turn a length read back from the 3D scene into whole millimetres. */
export function metresToMillimetres(metres: number): number {
    return Math.round(metres * MILLIMETRES_PER_METRE);
}
