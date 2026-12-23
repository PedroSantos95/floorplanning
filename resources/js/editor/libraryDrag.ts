import type { ShallowRef } from 'vue';
import { shallowReadonly, shallowRef } from 'vue';
import type { Item } from './model/items.ts';

/** What is dragged: a model of the library or a product. */
export type CarriedItem = {
    /** What a drop adds. It gets its id and its place from the view. */
    item: Item;
    /** Follows the pointer until it is over a view. */
    pictureUrl: string;
};

/** A view that takes models from the library. */
export type DropTarget = {
    /** Anywhere on this element, and on what lies over it inside it. */
    element: () => Element | null;
    drop: (drag: LibraryDrag) => void;
};

/** An item on its way from the library to a view. */
export type LibraryDrag = CarriedItem & {
    /** The pointer in the window, in pixels. */
    clientX: number;
    clientY: number;
    /** Alt is held, which turns snapping off. */
    alt: boolean;
    /** The view under the pointer. It shows what a drop would add. */
    over?: DropTarget;
};

export type LibraryDrags = {
    /** Nothing until the pointer has moved a little. */
    current: Readonly<ShallowRef<LibraryDrag | undefined>>;
    /** The left button went down on a model or a product. */
    start: (carried: CarriedItem, event: PointerEvent) => void;
    /** Returns a function that stops accepting. */
    accept: (target: DropTarget) => () => void;
    dispose: () => void;
};

/** A press that moves less than this is a click. */
const DRAG_PIXELS = 4;

/**
 * Dragging a model or a product out of the library. It uses pointer events,
 * because the browser's own drag and drop shows a picture of its own and hides
 * Alt. The view under the pointer reads `current` and draws the item itself.
 */
export function createLibraryDrags(): LibraryDrags {
    const current = shallowRef<LibraryDrag>();
    const targets = new Set<DropTarget>();
    let pressed: { carried: CarriedItem; event: PointerEvent } | undefined;

    const targetAt = (x: number, y: number) => {
        const under = document.elementFromPoint(x, y);

        return [...targets].find((target) => target.element()?.contains(under));
    };

    const onMove = (event: PointerEvent) => {
        if (!pressed || event.pointerId !== pressed.event.pointerId) {
            return;
        }

        const { clientX, clientY, altKey: alt } = event;
        const { carried, event: from } = pressed;

        if (
            current.value ||
            Math.hypot(clientX - from.clientX, clientY - from.clientY) >=
                DRAG_PIXELS
        ) {
            const over = targetAt(clientX, clientY);

            current.value = { ...carried, clientX, clientY, alt, over };
        }
    };

    const onUp = (event: PointerEvent) => {
        if (event.pointerId !== pressed?.event.pointerId) {
            return;
        }

        onMove(event);

        const drag = current.value;

        stop();
        drag?.over?.drop(drag);
    };

    /** The editor's keys would change the home in the middle of the drag. */
    const onKey = (event: KeyboardEvent) => {
        if (!current.value) {
            return;
        }

        event.stopPropagation();

        if (event.key === 'Escape' && event.type === 'keydown') {
            stop();
        } else if (event.key === 'Alt') {
            // Without this, Windows moves the focus to the browser's menu.
            event.preventDefault();
            current.value = { ...current.value, alt: event.type === 'keydown' };
        }
    };

    const stop = () => {
        pressed = undefined;
        current.value = undefined;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', stop);
        window.removeEventListener('blur', stop);
        window.removeEventListener('keydown', onKey, { capture: true });
        window.removeEventListener('keyup', onKey, { capture: true });
    };

    return {
        current: shallowReadonly(current),
        start(carried, event) {
            if (event.button !== 0 || pressed) {
                return;
            }

            pressed = { carried, event };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', stop);
            window.addEventListener('blur', stop);
            window.addEventListener('keydown', onKey, { capture: true });
            window.addEventListener('keyup', onKey, { capture: true });
        },
        accept(target) {
            targets.add(target);

            return () => targets.delete(target);
        },
        dispose: stop,
    };
}
