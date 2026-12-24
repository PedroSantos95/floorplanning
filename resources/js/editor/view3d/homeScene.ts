import {
    Box3,
    CircleGeometry,
    Fog,
    Group,
    MathUtils,
    Mesh,
    Plane,
    Raycaster,
    Scene,
    Vector2,
    Vector3,
    WebGLRenderer,
} from 'three';
import type { DrawnHome, HomeDocuments } from '../model/documents.ts';
import type { Point } from '../model/geometry.ts';
import { footprintOf } from '../model/footprint.ts';
import { boundsOf } from '../model/geometry.ts';
import type { Item } from '../model/items.ts';
import { haveSameLook } from '../model/lamps.ts';
import type { ItemLooks } from '../model/productItem.ts';
import type { DrawnModel } from '../model/library.ts';
import type { Selected } from '../model/selection.ts';
import { faceId, idsOf, roomSelection } from '../model/selection.ts';
import { hasSameShape, sunOf } from '../model/sun.ts';
import { metresToMillimetres, millimetresToMetres } from '../model/units.ts';
import { defaultStart } from '../model/walking.ts';
import type { CameraLink } from './cameraLink.ts';
import { createCeilingLayer } from './ceilingLayer.ts';
import { createDaylight } from './daylight.ts';
import { createFloorLayer } from './floorLayer.ts';
import { createFrames } from './frames.ts';
import { createCustomShapes } from './customShapes.ts';
import { createItemLayer } from './itemLayer.ts';
import { createItemMarks } from './itemMarks.ts';
import { createLampLights } from './lampLights.ts';
import type { ItemHit, ItemView, PlanPlace } from './itemTool.ts';
import type { CreateLayer } from './layer.ts';
import { createMaterials } from './materials.ts';
import { createMerged } from './merged.ts';
import { createModelFiles } from './modelFiles.ts';
import { createOpeningLayer } from './openingLayer.ts';
import { createOrbitCamera } from './orbitCamera.ts';
import { createPhotoFiles } from './photoFiles.ts';
import { createRoofLayer } from './roofLayer.ts';
import { createSurfaceMarks } from './surfaceMarks.ts';
import type { WalkAnswer, WalkCamera } from './walkCamera.ts';
import { createWalkCamera } from './walkCamera.ts';
import type { WallMeshData } from './wallLayer.ts';
import { createWallLayer } from './wallLayer.ts';

/**
 * Everything the scene shows of a plan. Add a new kind of thing here. The items
 * are not in it, because they also need the library.
 */
const PLAN_LAYERS: readonly CreateLayer[] = [
    createFloorLayer,
    createWallLayer,
    createOpeningLayer,
    createCeilingLayer,
    createRoofLayer,
];

const UP = new Vector3(0, 1, 0);

/** How far outside the home a walk can start, in metres. */
const GARDEN = 5;

/** How near the pointer has to be to the ring that turns an item. */
const RING_REACH = 7;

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
    /** What the pointer is over and where, to select and drag items. */
    items: ItemView & {
        /** Mark the items, the room or the wall face that is selected. */
        select: (selection: readonly Selected[]) => void;
        /** An item from the library that has not been dropped yet. */
        showNew: (item?: Item) => void;
        /** Products were changed or deleted, so other photos may be shown. */
        showProducts: () => void;
        /** While something is dragged, the camera stays where it is. */
        holdCamera: (held: boolean) => void;
    };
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
 * `onWalkEnd` is called when a walk ends, whoever ended it. `onModelProblem` is
 * called once, when the first model file cannot be loaded. Scenes
 * with the same `link` are seen from the same place.
 *
 * @throws when the browser cannot create a WebGL context.
 */
export function createHomeScene(
    canvas: HTMLCanvasElement,
    {
        read,
        library,
        looks,
        onWalkEnd,
        onModelProblem,
        link,
    }: {
        read: () => DrawnHome;
        library: readonly DrawnModel[];
        /** The names are not used. */
        looks: Pick<ItemLooks, 'tintOf' | 'photoOf' | 'customOf'>;
        onWalkEnd: () => void;
        onModelProblem: () => void;
        link?: CameraLink;
    },
): HomeScene {
    // Colours are given and shown as sRGB, which is what Three.js does unless
    // told otherwise. Textures with colours have to say so themselves.
    const renderer = new WebGLRenderer({ canvas, antialias: true });
    const materials = createMaterials();
    const daylight = createDaylight(renderer);
    const redraw = () => {
        isContentNew = true;
        frames.request();
    };
    const planLayers = PLAN_LAYERS.map((create) => create(materials, redraw));
    const lamps = createLampLights(library, looks.customOf);
    const onLoad = () => {
        itemLayer.showLoaded();
        lamps.showLoaded();
        redraw();
    };
    const files = createModelFiles({
        library,
        onLoad,
        onFail: onModelProblem,
    });
    const photos = createPhotoFiles({ onLoad });
    const customShapes = createCustomShapes();
    const itemLayer = createItemLayer(materials, files, library, {
        tintOf: looks.tintOf,
        photoFor(item) {
            const url = looks.photoOf(item);

            return url === undefined ? undefined : photos.get(url);
        },
        customFor(item) {
            const model = looks.customOf(item);

            return model && customShapes.get(model);
        },
    });
    const layers = [...planLayers, itemLayer];
    const building = createMerged(
        layers.filter(({ isMerged }) => isMerged).map(({ object }) => object),
    );
    const content = new Group().add(
        building.object,
        ...layers
            .filter(({ isMerged }) => !isMerged)
            .map(({ object }) => object),
    );
    // Beside the content, because it neither throws a shadow nor takes one.
    const marks = createItemMarks();
    const surfaceMarks = createSurfaceMarks();

    const ground = new Mesh(
        new CircleGeometry(1, 64).rotateX(-Math.PI / 2),
        materials.ground,
    );
    ground.renderOrder = -1;
    ground.receiveShadow = true;
    lamps.applyTo(ground);

    const scene = new Scene();
    const fog = new Fog(0);
    scene.background = daylight.sky;
    scene.fog = fog;
    scene.add(
        ground,
        daylight.object,
        lamps.object,
        content,
        surfaceMarks.object,
        marks.object,
    );

    let shown: DrawnHome | undefined;
    let surfaces: readonly Selected[] = [];
    let isVisible = true;
    let isContentNew = false;
    let isHeld = false;
    let selected: ReadonlySet<string> = new Set();
    let newItem: Item | undefined;
    let areMarksOld = true;

    /** The home with what is being dragged out of the library. */
    let withNew: { from: Item[]; item: Item; items: Item[] } | undefined;

    const itemsToShow = (items: Item[]) => {
        if (!newItem) {
            return items;
        }

        // The same list as long as nothing has changed, like the store's.
        if (withNew?.from !== items || withNew.item !== newItem) {
            withNew = {
                from: items,
                item: newItem,
                items: [...items, newItem],
            };
        }

        return withNew.items;
    };

    const draw = () => {
        const home = read();
        const documents = { ...home, items: itemsToShow(home.items) };
        const { outsideColour, ceilingColour } = home.settings;
        // Paint is part of the plan, so a new colour alone comes here too.
        const isPlanNew =
            !shown ||
            !hasSameShape(documents.plan, shown.plan) ||
            outsideColour !== shown.settings.outsideColour;

        materials.ceiling.color.set(ceilingColour);

        // The sun is not for the layers, and it changes often during a drag.
        // The camera leaves items alone, or it would move while one is dragged.
        if (isPlanNew) {
            planLayers.forEach((layer) => layer.update(documents));
            building.update();
            orbit.setHome(homeBox(documents));
            walker.setPlan(documents.plan);
            isContentNew = true;
        }

        if (isPlanNew || documents.items !== shown?.items) {
            itemLayer.update(documents);
            lamps.update(documents, isPlanNew);
            areMarksOld = true;

            // The light of a lamp changes no shadow, not even its own.
            if (!shown || !haveSameLook(documents.items, shown.items)) {
                isContentNew = true;
            }
        }

        if (areMarksOld) {
            areMarksOld = false;
            marks.show(
                newItem
                    ? [newItem]
                    : documents.items.filter(({ id }) => selected.has(id)),
                documents.plan,
            );
            surfaceMarks.show(documents.plan, surfaces);
        }

        if (!shown || documents.plan.sun !== shown.plan.sun) {
            daylight.setSun(sunOf(documents.plan));
        }

        if (isContentNew) {
            isContentNew = false;
            lamps.applyTo(content);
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
        marks.object.visible = !isWalking;
        surfaceMarks.object.visible = !isWalking;
        marks.follow(camera, pixelAt);

        const { hasNewShadows, goesOn } = lamps.prepare(
            camera,
            performance.now(),
        );

        if (hasNewShadows) {
            renderer.shadowMap.needsUpdate = true;
        }

        // Not `||`, because both have something to prepare.
        if ([daylight.prepareShadows(), goesOn].includes(true)) {
            frames.request();
        }

        renderer.render(scene, camera);
    };

    const frames = createFrames(draw);
    const orbit = createOrbitCamera(
        canvas,
        homeBox(read()),
        frames.request,
        link,
    );
    const updateOrbit = () =>
        orbit.setEnabled(isVisible && !isHeld && !walker.isWalking());

    /** The size of a pixel at a point of the scene, in metres. */
    const pixelAt = (point: Vector3) =>
        (2 *
            Math.tan(MathUtils.degToRad(orbit.camera.fov / 2)) *
            orbit.camera.position.distanceTo(point)) /
        Math.max(1, canvas.clientHeight);

    /** Everything that differs between walking and looking from outside. */
    const showWalking = (isWalking: boolean) => {
        updateOrbit();
        walker.setFar(orbit.camera.far);
        materials.ceiling.visible = isWalking;
        frames.request();
    };

    const walker = createWalkCamera(canvas, () => {
        showWalking(false);
        onWalkEnd();
    });
    walker.setPlan(read().plan);

    const rayAt = (clientX: number, clientY: number) => {
        const { left, top, width, height } = canvas.getBoundingClientRect();
        const ray = new Raycaster();

        ray.setFromCamera(
            new Vector2(
                ((clientX - left) / width) * 2 - 1,
                1 - ((clientY - top) / height) * 2,
            ),
            orbit.camera,
        );

        return ray;
    };

    const isOnRing = (clientX: number, clientY: number) => {
        const { left, top, width, height } = canvas.getBoundingClientRect();

        return (
            marks.ring() !== undefined &&
            marks.ringPoints().some((point) => {
                const { x, y, z } = point.project(orbit.camera);

                return (
                    z < 1 &&
                    Math.hypot(
                        ((x + 1) / 2) * width + left - clientX,
                        ((1 - y) / 2) * height + top - clientY,
                    ) <= RING_REACH
                );
            })
        );
    };

    const pick = (clientX: number, clientY: number): ItemHit | undefined => {
        const ring = marks.ring();

        // It is drawn on top of everything.
        if (ring && !newItem && isOnRing(clientX, clientY)) {
            return { part: 'ring', ...ring };
        }

        const ray = rayAt(clientX, clientY);
        const hit = itemLayer.pick(ray);

        if (!hit) {
            return undefined;
        }

        // What stands behind a wall cannot be seen, and through glass it can.
        ray.far = hit.distance;

        const isHidden = ray
            .intersectObjects<Mesh>(planLayers.map(({ object }) => object))
            .some(({ object: { material } }) =>
                [materials.wall, materials.leaf, materials.frame].some(
                    (known) => known === material,
                ),
            );

        return isHidden
            ? undefined
            : {
                  part: 'item',
                  id: hit.id,
                  level: metresToMillimetres(hit.point.y),
              };
    };

    const placeAt = (
        clientX: number,
        clientY: number,
        level: number,
    ): PlanPlace | undefined => {
        const { ray } = rayAt(clientX, clientY);
        const point = ray.intersectPlane(
            new Plane(UP, -millimetresToMetres(level)),
            new Vector3(),
        );

        // Near the horizon a pixel is many metres wide.
        return point &&
            point.distanceTo(orbit.camera.position) < orbit.reach() * 1.5
            ? {
                  point: {
                      x: metresToMillimetres(point.x),
                      y: metresToMillimetres(point.z),
                  },
                  pixel: pixelAt(point) * metresToMillimetres(1),
              }
            : undefined;
    };

    const floorAt = (clientX: number, clientY: number) => {
        const ray = rayAt(clientX, clientY);

        const hit = ray
            .intersectObjects<Mesh>(planLayers.map(({ object }) => object))
            .find(({ object: { name } }) => ['floor', 'wall'].includes(name));

        if (hit && hit.object.name !== 'floor') {
            return undefined;
        }

        const point =
            hit?.point ??
            ray.ray.intersectPlane(new Plane(UP), new Vector3()) ??
            undefined;

        return point &&
            homeBox(read()).expandByScalar(GARDEN).containsPoint(point)
            ? {
                  x: metresToMillimetres(point.x),
                  y: metresToMillimetres(point.z),
              }
            : undefined;
    };

    /** Glass and the ceiling, which is not drawn, are not in the way. */
    const surfaceAt = (
        clientX: number,
        clientY: number,
    ): Selected | undefined => {
        const hit = rayAt(clientX, clientY)
            .intersectObjects<Mesh>(planLayers.map(({ object }) => object))
            .find(
                ({ object: { name, material } }) =>
                    ['floor', 'wall'].includes(name) ||
                    material === materials.leaf ||
                    material === materials.frame,
            );

        if (hit?.object.name === 'floor') {
            return roomSelection(read().plan, {
                x: metresToMillimetres(hit.point.x),
                y: metresToMillimetres(hit.point.z),
            })[0];
        }

        if (hit?.object.name === 'wall') {
            const { wallId, parts } = hit.object.userData as WallMeshData;
            const side = parts[hit.faceIndex!];

            return side === 'left' || side === 'right'
                ? { kind: 'face', id: faceId({ wallId, side }) }
                : undefined;
        }

        return undefined;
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
        resetCamera() {
            orbit.setHome(homeBox(read()));
            orbit.reset();
        },
        setShadows(shown) {
            daylight.setShadows(shown);
            lamps.setShadows(shown);
            frames.request();
        },
        setVisible(visible) {
            isVisible = visible;

            if (!visible) {
                walker.stop();
            }

            updateOrbit();
            frames.setPaused(!visible);
        },
        items: {
            pick,
            placeAt,
            surfaceAt,
            select(selection) {
                selected = idsOf(selection, 'item');
                surfaces = selection;
                areMarksOld = true;
                frames.request();
            },
            showProducts: onLoad,
            showNew(item) {
                newItem = item;
                areMarksOld = true;
                frames.request();
            },
            holdCamera(held) {
                isHeld = held;
                updateOrbit();
            },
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
            files.dispose();
            photos.dispose();
            customShapes.dispose();
            marks.dispose();
            surfaceMarks.dispose();
            building.dispose();
            daylight.dispose();
            lamps.dispose();
            ground.geometry.dispose();
            Object.values(materials).forEach((material) => material.dispose());
            renderer.dispose();
            // Browsers keep only a few WebGL contexts. Give this one back now
            // instead of waiting for garbage collection.
            renderer.forceContextLoss();
        },
    };
}

/** The space the walls and the items take, in metres. */
function homeBox({ plan: { vertices, walls }, items }: HomeDocuments): Box3 {
    const { minX, minY, maxX, maxY } =
        boundsOf([
            ...vertices,
            ...items.flatMap((item) => footprintOf(item)),
        ]) ?? EMPTY_HOME;
    const height = Math.max(
        0,
        ...walls.map((wall) => wall.height),
        ...items.map((item) => item.height),
    );
    const toScene = (x: number, y: number, level: number) =>
        new Vector3(
            millimetresToMetres(x),
            millimetresToMetres(level),
            millimetresToMetres(y),
        );

    return new Box3(toScene(minX, minY, 0), toScene(maxX, maxY, height));
}
