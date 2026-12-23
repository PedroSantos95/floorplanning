import type { Item } from './items.ts';
import type { Plan } from './plan.ts';

/** What the user edits. Both are replaced on every change. */
export type HomeDocuments = { plan: Plan; items: Item[] };
