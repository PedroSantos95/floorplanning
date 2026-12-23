import {
    BoxGeometry,
    DirectionalLight,
    HemisphereLight,
    Mesh,
    MeshStandardMaterial,
    PerspectiveCamera,
    Scene,
    WebGLRenderer,
} from 'three';
import { millimetresToMetres } from '../model/units.ts';

const BOX_SIZE_MM = 1000;
const RADIANS_PER_SECOND = 0.6;

export type PlaceholderScene = {
    dispose: () => void;
};

/**
 * Draw a lit, rotating box on the canvas, at the size the canvas has on the
 * page. The caller must call `dispose` when the canvas leaves the page.
 *
 * The permanent loop is for this placeholder only. The real 3D view draws a
 * frame when something changed.
 *
 * @throws when the browser cannot create a WebGL context.
 */
export function createPlaceholderScene(
    canvas: HTMLCanvasElement,
): PlaceholderScene {
    const renderer = new WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
    });

    const size = millimetresToMetres(BOX_SIZE_MM);
    const geometry = new BoxGeometry(size, size, size);
    const material = new MeshStandardMaterial({
        color: 0xd97706,
        roughness: 0.6,
    });
    const box = new Mesh(geometry, material);

    const sun = new DirectionalLight(0xffffff, 3);
    sun.position.set(2, 4, 3);

    const scene = new Scene();
    scene.add(box, sun, new HemisphereLight(0xffffff, 0x64748b, 1));

    const camera = new PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(0, 1.2, 2.8);
    camera.lookAt(0, 0, 0);

    const draw = () => renderer.render(scene, camera);

    const resize = () => {
        const { clientWidth, clientHeight } = canvas;

        if (clientWidth === 0 || clientHeight === 0) {
            return;
        }

        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(clientWidth, clientHeight, false);
        camera.aspect = clientWidth / clientHeight;
        camera.updateProjectionMatrix();
        // Resizing clears the canvas, so draw at once to avoid a blank frame.
        draw();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    renderer.setAnimationLoop((milliseconds) => {
        box.rotation.y = (milliseconds / 1000) * RADIANS_PER_SECOND;
        draw();
    });

    return {
        dispose() {
            renderer.setAnimationLoop(null);
            observer.disconnect();
            geometry.dispose();
            material.dispose();
            renderer.dispose();
            // Browsers keep only a few WebGL contexts. Give this one back now
            // instead of waiting for garbage collection.
            renderer.forceContextLoss();
        },
    };
}
