import type { WalkSettings } from '../model/walkSettings.ts';
import { readWalkSettings } from '../model/walkSettings.ts';
import type { WalkHeights } from './walkHeights.ts';
import { createWalkHeights } from './walkHeights.ts';

const KEY = 'shared.heights';

/**
 * The heights of someone who opened a share link. They stay in this browser and
 * are never sent. Where it does not let the page store anything they last until
 * the page is closed.
 *
 * @param storage may throw, which reading `window.localStorage` does when the
 *     user has blocked it.
 */
export function createViewerHeights(
    defaults: WalkSettings,
    storage: () => Pick<Storage, 'getItem' | 'setItem'> = () =>
        window.localStorage,
): WalkHeights {
    return createWalkHeights(read() ?? defaults, (settings) => {
        try {
            storage().setItem(KEY, JSON.stringify(settings));
        } catch {
            // Not stored, and the walk works all the same.
        }
    });

    function read(): WalkSettings | undefined {
        try {
            return readWalkSettings(
                JSON.parse(storage().getItem(KEY) ?? 'null'),
            );
        } catch {
            return undefined;
        }
    }
}
