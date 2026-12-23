import {
    Box3,
    CircleGeometry,
    Fog,
    Group,
    Mesh,
    Plane,
    Raycaster,
    Scene,
    Vector2,
    Vector3,
    WebGLRenderer,
} from 'three';
import type { HomeDocuments } from '../model/documents.ts';
import type { Point } from '../model/geometry.ts';
import { boundsOf } from '../model/geometry.ts';
import type { Plan } from '../model/plan.ts';
import { hasSameShape, sunOf } from '../model/sun.ts';
import { metresToMillimetres, millimetresToMetres } from '../model/units.ts';
import { defaultStart } from '../model/walking.ts';
import { createCeilingLayer } from './ceilingLayer.ts';
import { createDaylight } from './daylight.ts';
import { createFloorLayer } from './floorLayer.ts';
import { createFrames } from './frames.ts';
import type { CreateLayer } from './layer.ts';
import { createMaterials } from './materials.ts';
import { createOpeningLayer } from './openingLayer.ts';
import { createOrbitCamera } from './orbitCamera.ts';
import { createRoofLayer } from './roofLayer.ts';
import type { WalkAnswer, WalkCamera } from './walkCamera.ts';
import { createWalkCamera } from './walkCamera.ts';
import { createWallLayer } from './wallLayer.ts';

/** Everything the scene shows of a home. Add a new kind of thing here. */
const LAYERS: readonly CreateLayer[] = [
    createFloorLayer,
    createWallLayer,
    createOpeningLayer,
    createCeilingLayer,
    createRoofLayer,
];

const UP = new Vector3(0, 1, 0);

/** How far outside the home a walk can start, in metres. */
const GARDEN = 5;

/** What the camera looks at while the home is empty, in millimetres. */
const EMPTY_HOME = { minX: -4000, minY: -3000, maxX: 4000, maxY: 3000 };

export type HomeScene = {
    /** The home has changed. */
    refresh: () => void;
    /** Show the whole home. */
    resetCamera: () => void;
    /** Without shadows a slow computer has less to do. */
    setShadows: (shown: boolean) => void;
    /** A scene that is not visible draws nothing and catches up later. */
    setVisible: (visible: boolean) => void;
    /** The point of the plan under a pointer on the floor or just outside. */
    floorAt: (clientX: number, clientY: number) => Point | undefined;
    walk: {
        /** Without a point it starts at the first door. */
        start: (point?: Point) => Promise<WalkAnswer>;
        stop: () => void;
    } & Pick<WalkCamera, 'setEyeHeight' | 'keyDown' | 'keyUp' | 'releaseKeys'>;
    dispose: () => void;
};

/**
 * The 3D view of a home, at the size the canvas has on the page. It reads the
 * home when it draws and never changes it. The caller must call `dispose` when
 * the canvas leaves the page.
 *
 * `onWalkEnd` is called when a walk ends, whoever ended it.
 *
 * @throws when the browser cannot create a WebGL context.
 */
export function createHomeScene(
    canvas: HTMLCanvasElement,
    read: () => HomeDocuments,
    onWalkEnd: () => void,
): HomeScene {
    // Colours are given and shown as sRGB, which is what Three.js does unless
    // told otherwise. Textures with colours have to say so themselves.
    const renderer = new WebGLRenderer({ canvas, antialias: true });
    const materials = createMaterials();
    const daylight = createDaylight(renderer);
    const layers = LAYERS.map((create) =>
        create(materials, () => {
            isContentNew = true;
            frames.request();
        }),
    );
    const content = new Group().add(...layers.map(({ object }) => object));

    const ground = new Mesh(
        new CircleGeometry(1, 64).rotateX(-Math.PI / 2),
        materials.ground,
    );
    ground.renderOrder = -1;
    ground.receiveShadow = true;

    const scene = new Scene();
    const fog = new Fog(0);
    scene.background = daylight.sky;
    scene.fog = fog;
    scene.add(ground, daylight.object, content);

    let shown: HomeDocuments | undefined;
    let isVisible = true;
    let isContentNew = false;

    const draw = () => {
        const documents = read();

        // The sun is not for the layers, and it changes often during a drag.
        if (
            !shown ||
            documents.items !== shown.items ||
            !hasSameShape(documents.plan, shown.plan)
        ) {
            layers.forEach((layer) => layer.update(documents));
            orbit.setHome(homeBox(documents.plan));
            walker.setPlan(documents.plan);
            isContentNew = true;
        }

        if (!shown || documents.plan.sun !== shown.plan.sun) {
            daylight.setSun(sunOf(documents.plan));
        }

        if (isContentNew) {
            isContentNew = false;
            daylight.setContent(new Box3().setFromObject(content));
        }

        shown = documents;

        const isWalking = walker.isWalking();

        if (isWalking) {
            walker.step(performance.now());
            // Keep drawing until the walk ends.
            frames.request();
        }

        // The ground has no end: it goes along with the camera and fades out.
        const { camera } = isWalking ? walker : orbit;
        fog.color.copy(daylight.sky);
        fog.near = orbit.reach() * 1.5;
        fog.far = orbit.camera.far;
        ground.position.set(camera.position.x, 0, camera.position.z);
        ground.scale.setScalar(orbit.camera.far);

        daylight.follow(camera, orbit.camera.far * 0.9);

        renderer.render(scene, camera);
    };

    const frames = createFrames(draw);
    const orbit = createOrbitCamera(
        canvas,
        homeBox(read().plan),
        frames.request,
    );

    /** Everything that differs between walking and looking from outside. */
    const showWalking = (isWalking: boolean) => {
        orbit.setEnabled(isVisible && !isWalking);
        walker.setFar(orbit.camera.far);
        materials.ceiling.colorWrite = isWalking;
        materials.ceiling.depthWrite = isWalking;
        frames.request();
    };

    const walker = createWalkCamera(canvas, () => {
        showWalking(false);
        onWalkEnd();
    });
    walker.setPlan(read().plan);

    const floorAt = (clientX: number, clientY: number) => {
        const { left, top, width, height } = canvas.getBoundingClientRect();
        const ray = new Raycaster();

        ray.setFromCamera(
            new Vector2(
                ((clientX - left) / width) * 2 - 1,
                1 - ((clientY - top) / height) * 2,
            ),
            orbit.camera,
        );

        const hit = ray
            .intersectObjects<Mesh>(layers.map(({ object }) => object))
            .find(({ object: { material } }) =>
                [materials.floor, materials.wall].some(
                    (known) => known === material,
                ),
            );

        if (hit && hit.object.material !== materials.floor) {
            return undefined;
        }

        const point =
            hit?.point ??
            ray.ray.intersectPlane(new Plane(UP), new Vector3()) ??
            undefined;

        return point &&
            homeBox(read().plan).expandByScalar(GARDEN).containsPoint(point)
            ? {
                  x: metresToMillimetres(point.x),
                  y: metresToMillimetres(point.z),
              }
            : undefined;
    };

    const observer = new ResizeObserver(() => {
        const { clientWidth, clientHeight } = canvas;

        // The canvas is hidden.
        if (clientWidth === 0 || clientHeight === 0) {
            return;
        }

        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(clientWidth, clientHeight, false);
        orbit.resize(clientWidth, clientHeight);
        walker.resize(clientWidth, clientHeight);
        // Resizing clears the canvas, so draw at once to avoid a blank frame.
        draw();
    });
    observer.observe(canvas);

    canvas.addEventListener('webglcontextrestored', frames.request);

    return {
        refresh: frames.request,
        resetCamera: orbit.reset,
        setShadows(shown) {
            daylight.setShadows(shown);
            frames.request();
        },
        setVisible(visible) {
            isVisible = visible;

            if (!visible) {
                walker.stop();
            }

            orbit.setEnabled(visible && !walker.isWalking());
            frames.setPaused(!visible);
        },
        floorAt,
        walk: {
            async start(point) {
                const facing = orbit.camera.getWorldDirection(new Vector3());
                const answer = await walker.start(
                    point
                        ? { point, facing: { x: facing.x, y: facing.z } }
                        : defaultStart(read().plan),
                );

                if (answer === 'walking') {
                    showWalking(true);
                }

                return answer;
            },
            stop: walker.stop,
            setEyeHeight: walker.setEyeHeight,
            keyDown: walker.keyDown,
            keyUp: walker.keyUp,
            releaseKeys: walker.releaseKeys,
        },
        dispose() {
            walker.dispose();
            frames.dispose();
            observer.disconnect();
            canvas.removeEventListener('webglcontextrestored', frames.request);
            orbit.dispose();
            layers.forEach((layer) => layer.dispose());
            daylight.dispose();
            ground.geometry.dispose();
            Object.values(materials).forEach((material) => material.dispose());
            renderer.dispose();
            // Browsers keep only a few WebGL contexts. Give this one back now
            // instead of waiting for garbage collection.
            renderer.forceContextLoss();
        },
    };
}

/** The space the walls take, in metres. */
function homeBox({ vertices, walls }: Plan): Box3 {
    const { minX, minY, maxX, maxY } = boundsOf(vertices) ?? EMPTY_HOME;
    const height = Math.max(0, ...walls.map((wall) => wall.height));
    const toScene = (x: number, y: number, level: number) =>
        new Vector3(
            millimetresToMetres(x),
            millimetresToMetres(level),
            millimetresToMetres(y),
        );

    return new Box3(toScene(minX, minY, 0), toScene(maxX, maxY, height));
}
