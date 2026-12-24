/**
 * Tells when no pointer is pressed, for something that arrives by itself and
 * must not change the home in the middle of a drag.
 */
export function createPointerRest(target: EventTarget): {
    whenReleased: () => Promise<void>;
    dispose: () => void;
} {
    let isPressed = false;
    let waiting: (() => void)[] = [];

    const follow = (event: Event) => {
        const { type, buttons } = event as PointerEvent;

        // A release outside the window is only seen when the pointer is back.
        isPressed =
            type === 'pointerdown' ||
            (type === 'pointermove' && isPressed && buttons !== 0);

        if (!isPressed && waiting.length > 0) {
            const ready = waiting;

            waiting = [];
            // After the listeners of the drag itself.
            setTimeout(() => ready.forEach((resolve) => resolve()));
        }
    };
    const EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'];

    EVENTS.forEach((name) =>
        target.addEventListener(name, follow, { capture: true }),
    );

    return {
        whenReleased: () =>
            isPressed
                ? new Promise((resolve) => waiting.push(resolve))
                : Promise.resolve(),
        dispose: () =>
            EVENTS.forEach((name) =>
                target.removeEventListener(name, follow, { capture: true }),
            ),
    };
}
