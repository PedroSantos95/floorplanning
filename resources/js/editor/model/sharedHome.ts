import type { CustomModel } from './customModel.ts';
import type { DrawnHome } from './documents.ts';
import type { Item } from './items.ts';
import type { DrawnModel, LibraryModel } from './library.ts';

/**
 * One variant of a home as someone with a share link gets it. The server names
 * every field in `app/Homes/SharedHome.php`. What is not named there is missing
 * here, so a new field has to be optional or be added there too.
 */
export type SharedHome = Omit<DrawnHome, 'items'> & {
    /** Only the models that the items use. */
    library: (DrawnModel & Pick<LibraryModel, 'name' | 'outline'>)[];
    /** The place of its custom model in the list, for an item that shows one. */
    items: (Item & { customModel?: number })[];
    customModels: CustomModel[];
};
