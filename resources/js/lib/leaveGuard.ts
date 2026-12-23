import { router } from '@inertiajs/vue3';

type Guard = {
    mayLeave: () => boolean;
    isUnsaved: () => boolean;
    /** Where the guarded page is in the tab's history. */
    position: number;
};

let guard: Guard | undefined;
let isReturning = false;

/**
 * Listen for the Back and Forward buttons. Call this before Inertia starts:
 * the browser has already moved when `popstate` fires, and listeners on the
 * window run in the order they were added. Only the first one can stop Inertia
 * from showing the other page, and then go back to its place in the history.
 */
export function initializeLeaveGuard(): void {
    if (typeof window === 'undefined') {
        return;
    }

    window.addEventListener('popstate', (event) => {
        if (isReturning) {
            isReturning = false;
            event.stopImmediatePropagation();

            return;
        }

        if (!guard || guard.mayLeave()) {
            return;
        }

        event.stopImmediatePropagation();
        isReturning = true;
        window.history.go(guard.position - historyPosition() || 1);
    });

    window.addEventListener('beforeunload', (event) => {
        if (guard?.isUnsaved()) {
            event.preventDefault();
        }
    });

    router.on('before', (event) => {
        const { prefetch, async } = event.detail.visit;

        return prefetch || async || !guard || guard.mayLeave();
    });
}

/**
 * Ask before the user leaves the page while `isUnsaved` is true. Covers links
 * inside the app, the Back and Forward buttons, reloading and closing the tab.
 *
 * @returns a function that removes the guard.
 */
export function guardLeaving(
    isUnsaved: () => boolean,
    message: string,
): () => void {
    const added: Guard = {
        isUnsaved,
        mayLeave: () => !isUnsaved() || window.confirm(message),
        position: historyPosition(),
    };

    guard = added;

    return () => {
        if (guard === added) {
            guard = undefined;
        }
    };
}

/** Older browsers do not tell. */
function historyPosition(): number {
    const { navigation } = window as {
        navigation?: { currentEntry?: { index: number } | null };
    };

    return navigation?.currentEntry?.index ?? 0;
}
