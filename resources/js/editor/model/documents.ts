import type { Item } from './items.ts';
import type { Plan } from './plan.ts';
import type { PlanImage } from './planImage.ts';
import type { Dismissal } from './warnings.ts';

/** What the user edits. Both are replaced on every change. */
export type HomeDocuments = { plan: Plan; items: Item[] };

/**
 * Everything undo and redo cover: what the user edits, the warnings they have
 * dismissed and the image below the plan.
 */
export type StoredDocuments = HomeDocuments & {
    dismissals: Dismissal[];
    planImage: PlanImage | undefined;
};
