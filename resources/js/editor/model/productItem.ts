import type { Item } from './items.ts';
import { newItem } from './items.ts';
import type { ItemSize, SizedModel } from './itemSize.ts';
import { isSameSize, outsideLimits, sizedModelOf, sizeOf } from './itemSize.ts';
import type { LibraryModel } from './library.ts';
import { BOX_ID } from './library.ts';
import { matchProduct } from './matchProduct.ts';
import type { Product } from './product.ts';

/*
 * An item that stands for a product. It keeps the id of the product and has its
 * own size and colour, so it stays as it is when the product is changed or
 * deleted.
 */

/** The products by id. One that is not there was deleted. */
export type ProductsById = ReadonlyMap<number, Product>;

export function productOf(
    { productId }: Pick<Item, 'productId'>,
    products: ProductsById,
): Product | undefined {
    return productId === undefined ? undefined : products.get(productId);
}

/** The name of the product, or else of the model. */
export function itemNameOf(
    item: Item,
    library: ReadonlyMap<string, Pick<LibraryModel, 'name'>>,
    products: ProductsById,
): string {
    return (
        productOf(item, products)?.name ??
        library.get(item.libraryModelId)?.name ??
        item.libraryModelId
    );
}

/** How items are shown, the same in every view. */
export type ItemLooks = {
    nameOf: (item: Item) => string;
    /** The colour of its product, when its model takes one. */
    tintOf: (item: Item) => string | undefined;
    /** The address of the photo a box shows. */
    photoOf: (item: Item) => string | undefined;
};

/**
 * It asks for the products every time, because they change. Without products,
 * as for someone with a share link, items keep their colour and have the names
 * of their models, and a box has no photo.
 */
export function itemLooks(
    library: readonly Pick<LibraryModel, 'id' | 'name' | 'tintable'>[],
    products: () => ProductsById = () => new Map(),
): ItemLooks {
    const models = new Map(library.map((model) => [model.id, model]));

    return {
        nameOf: (item) => itemNameOf(item, models, products()),
        tintOf: (item) => tintOf(item, models),
        photoOf: (item) => photoOnBox(item, products()),
    };
}

/**
 * A new item for a product, at its exact size. It still needs its place.
 * Nothing when the library has not been installed.
 */
export function newProductItem(
    product: Product,
    library: readonly LibraryModel[],
    colour: string | undefined,
    id: string,
): Item | undefined {
    const { model, reason } = matchProduct(product, library);

    if (!model) {
        return undefined;
    }

    return {
        ...newItem(model, id),
        ...sizeOf(product),
        // A box for a lamp that fits no model hangs like the lamp.
        ...(reason.categories[0] === 'ceiling-lamp'
            ? { mount: 'ceiling' as const }
            : {}),
        productId: product.id,
        ...(colour === undefined ? {} : { colour }),
    };
}

/** The colour an item is shown in, when its model takes one. */
export function tintOf(
    { colour, libraryModelId }: Item,
    library: ReadonlyMap<string, Pick<LibraryModel, 'tintable'>>,
): string | undefined {
    return library.get(libraryModelId)?.tintable ? colour : undefined;
}

/** The address of the photo that a box shows of its product. */
export function photoOnBox(
    item: Item,
    products: ProductsById,
): string | undefined {
    return item.libraryModelId === BOX_ID
        ? (productOf(item, products)?.photoUrl ?? undefined)
        : undefined;
}

/** Whether a model can be shown at the size of an item. */
export function canHaveModel(item: ItemSize, model: LibraryModel): boolean {
    return outsideLimits(item, model.limits).length === 0;
}

/**
 * The same item with another model. Its size, its product and its colour stay.
 * The same list comes back when the model cannot have the size.
 */
export function changeModel(
    items: Item[],
    id: string,
    model: LibraryModel,
): Item[] {
    return items.some(
        (item) =>
            item.id === id &&
            item.libraryModelId !== model.id &&
            canHaveModel(item, model),
    )
        ? items.map((item) =>
              item.id === id
                  ? {
                        ...item,
                        libraryModelId: model.id,
                        // The box stands or hangs like what it takes the place of.
                        ...(model.id === BOX_ID ? {} : { mount: model.mount }),
                    }
                  : item,
          )
        : items;
}

/** The size an item goes back to: that of its product, or else of its model. */
export function ownSizeOf(
    item: Item,
    library: ReadonlyMap<string, SizedModel>,
    products: ProductsById,
): ItemSize {
    return sizeOf(productOf(item, products) ?? sizedModelOf(item, library));
}

export function hasOwnSize(
    item: Item,
    library: ReadonlyMap<string, SizedModel>,
    products: ProductsById,
): boolean {
    return isSameSize(item, ownSizeOf(item, library, products));
}

/**
 * Give items their own size again. When the model of an item cannot have the
 * size of its product, it becomes a box, because the size counts more.
 */
export function resetSizes(
    items: Item[],
    ids: ReadonlySet<string>,
    library: ReadonlyMap<string, SizedModel>,
    products: ProductsById,
): Item[] {
    const isReset = (item: Item) =>
        ids.has(item.id) && !hasOwnSize(item, library, products);

    return items.some(isReset)
        ? items.map((item) => {
              if (!isReset(item)) {
                  return item;
              }

              const size = ownSizeOf(item, library, products);
              const { limits } = sizedModelOf(item, library);

              return {
                  ...item,
                  ...size,
                  ...(outsideLimits(size, limits).length > 0
                      ? { libraryModelId: BOX_ID }
                      : {}),
              };
          })
        : items;
}
