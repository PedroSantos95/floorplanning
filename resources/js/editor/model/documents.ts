import type { Item } from './items.ts';
import type { Plan } from './plan.ts';
import type { PlanImage } from './planImage.ts';

/** What the user edits. Both are replaced on every change. */
export type HomeDocuments = { plan: Plan; items: Item[] };

/** Everything undo and redo cover: what the user edits and the image below it. */
export type StoredDocuments = HomeDocuments & {
    planImage: PlanImage | undefined;
};
