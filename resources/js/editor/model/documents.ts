import type { Item } from './items.ts';
import type { HomeSettings, Plan } from './plan.ts';
import type { PlanImage } from './planImage.ts';
import type { Dismissal } from './warnings.ts';

/** What the user edits. Both are replaced on every change. */
export type HomeDocuments = { plan: Plan; items: Item[] };

/** A home as the 3D view draws it, also for someone with a share link. */
export type DrawnHome = HomeDocuments & {
    settings: Pick<HomeSettings, 'outsideColour' | 'ceilingColour'>;
};

/**
 * Everything undo and redo cover: what the user edits, the settings of the home,
 * the warnings they have dismissed, the products they own and the image below the
 * plan.
 */
export type StoredDocuments = HomeDocuments & {
    settings: HomeSettings;
    dismissals: Dismissal[];
    /** The ids of the products that the user does not have to buy. */
    owned: number[];
    planImage: PlanImage | undefined;
};
