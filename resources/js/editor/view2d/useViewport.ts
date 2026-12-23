import type { Ref, ShallowRef } from 'vue';
import {
    onBeforeUnmount,
    onMounted,
    shallowReadonly,
    shallowRef,
    watch,
} from 'vue';
import type { Bounds, Point } from '@/editor/model/geometry';
import type { Size, View } from '@/editor/model/viewport';
import {
    fitView,
    isInView,
    placeAt,
    showingView,
    zoomAt,
} from '@/editor/model/viewport';

const GLIDE_MS = 160;

export type Viewport = {
    /** What is drawn now. */
    view: Readonly<ShallowRef<View>>;
    /** What is drawn once a glide has ended. Pointer positions use this. */
    target: Readonly<ShallowRef<View>>;
    size: Readonly<ShallowRef<Size>>;
    pan: (by: Point) => void;
    zoom: (screen: Point, factor: number) => void;
    /** Bring all of the bounds in view. */
    fit: () => void;
    /** Move the plan smoothly until a point of it is at a point of the screen. */
    glide: (plan: Point, screen: Point) => void;
    /** Move the plan smoothly, if needed, until these bounds are seen well. */
    reveal: (bounds: Bounds) => void;
};

const PIXELS_PER_LINE = 16;

/** How much closer a turn of the wheel brings the plan. */
export function wheelFactor(event: WheelEvent): number {
    const pixels = event.deltaY * (event.deltaMode === 0 ? 1 : PIXELS_PER_LINE);
    // A pinch on a trackpad arrives as small steps with Ctrl.
    const speed = event.ctrlKey ? 0.01 : 0.0015;

    return Math.exp(-Math.max(-300, Math.min(300, pixels)) * speed);
}

/**
 * Pan and zoom for the element, which starts with the given bounds in view.
 * When all of them are in view and its width changes, they stay in view.
 */
export function useViewport(
    element: Ref<Element | null>,
    bounds: () => Bounds | undefined,
): Viewport {
    const size = shallowRef<Size>({ width: 0, height: 0 });
    const view = shallowRef<View>(fitView(undefined, size.value));
    const target = shallowRef<View>(view.value);
    let frame = 0;

    const show = (next: View) => {
        cancelAnimationFrame(frame);
        view.value = next;
        target.value = next;
    };

    const glideTo = (to: View) => {
        const from = view.value;

        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            show(to);

            return;
        }

        const began = performance.now();

        const step = (now: number) => {
            const done = Math.min(1, Math.max(0, now - began) / GLIDE_MS);
            const eased = 1 - (1 - done) ** 3;

            view.value = {
                x: from.x + (to.x - from.x) * eased,
                y: from.y + (to.y - from.y) * eased,
                scale: from.scale + (to.scale - from.scale) * eased,
            };

            if (done < 1) {
                frame = requestAnimationFrame(step);
            }
        };

        cancelAnimationFrame(frame);
        target.value = to;
        frame = requestAnimationFrame(step);
    };

    const observer = shallowRef<ResizeObserver>();

    onMounted(() => {
        observer.value = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            const before = size.value;

            // The plan is hidden. It comes back as it was.
            if (width === 0) {
                return;
            }

            size.value = { width, height };

            if (
                before.width === 0 ||
                (width !== before.width &&
                    isInView(bounds(), target.value, before))
            ) {
                show(fitView(bounds(), size.value));
            } else {
                // Keep the middle of the plan in the middle.
                show({
                    ...target.value,
                    x: target.value.x + (width - before.width) / 2,
                    y: target.value.y + (height - before.height) / 2,
                });
            }
        });
    });

    watch([element, observer], ([current, resizes]) => {
        resizes?.disconnect();

        if (current) {
            resizes?.observe(current);
        }
    });

    onBeforeUnmount(() => {
        observer.value?.disconnect();
        cancelAnimationFrame(frame);
    });

    return {
        view: shallowReadonly(view),
        target: shallowReadonly(target),
        size: shallowReadonly(size),
        pan: ({ x, y }) =>
            show({
                ...target.value,
                x: target.value.x + x,
                y: target.value.y + y,
            }),
        zoom: (screen, factor) => show(zoomAt(target.value, screen, factor)),
        fit: () => show(fitView(bounds(), size.value)),
        glide: (plan, screen) =>
            glideTo(placeAt(target.value.scale, plan, screen)),
        reveal(bounds) {
            const to = showingView(bounds, target.value, size.value);

            if (to !== target.value) {
                glideTo(to);
            }
        },
    };
}
