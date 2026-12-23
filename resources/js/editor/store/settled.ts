import type { ShallowRef } from 'vue';
import { shallowReadonly, shallowRef, watch } from 'vue';

export type Settled<T> = {
    /** Nothing until the first time. */
    value: Readonly<ShallowRef<T | undefined>>;
    dispose: () => void;
};

/** Changes that follow each other this fast, in milliseconds, are one. */
const DELAY = 60;

/**
 * Follows a value that changes, but never while a pointer is pressed. For work
 * that is too slow for every step of a drag. It looks at the pointer and not at
 * the drag, so it holds for every view and for every kind of drag.
 */
export function createSettled<T>(
    source: () => T,
    pointers: EventTarget | undefined = globalThis.window,
    delay = DELAY,
): Settled<T> {
    const value = shallowRef<T>();
    let isPressed = false;
    let isBehind = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = () => {
        clearTimeout(timer);

        if (isBehind && !isPressed) {
            timer = setTimeout(() => {
                isBehind = false;
                value.value = source();
            }, delay);
        }
    };

    const follow = (event: Event) => {
        const { type, buttons } = event as PointerEvent;
        // A release outside the window is only seen when the pointer is back.
        const next =
            type === 'pointerdown' ||
            (type === 'pointermove' && isPressed && buttons !== 0);

        if (next !== isPressed) {
            isPressed = next;
            schedule();
        }
    };

    const EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'];

    const stop = watch(
        source,
        () => {
            isBehind = true;
            schedule();
        },
        { flush: 'sync' },
    );

    // On the server there is nobody to wait for.
    if (pointers) {
        isBehind = true;
        schedule();
        EVENTS.forEach((name) =>
            pointers.addEventListener(name, follow, { capture: true }),
        );
    }

    return {
        value: shallowReadonly(value),
        dispose() {
            stop();
            clearTimeout(timer);
            EVENTS.forEach((name) =>
                pointers?.removeEventListener(name, follow, { capture: true }),
            );
        },
    };
}
