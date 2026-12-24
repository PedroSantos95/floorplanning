import type { CustomModel, CustomOf, ModelSource } from './customModel.ts';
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

/** The custom model an item shows. Without its product it shows none. */
export function customModelOf(
    item: Item,
    products: ProductsById,
): CustomModel | undefined {
    return item.modelSource === 'custom'
        ? (productOf(item, products)?.customModel ?? undefined)
        : undefined;
}

export function modelSourceOf(item: Item, products: ProductsById): ModelSource {
    return customModelOf(item, products)
        ? 'custom'
        : item.libraryModelId === BOX_ID
          ? 'box'
          : 'library';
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
    /** Its custom model, which has colours of its own and no photo. */
    customOf: CustomOf;
};

/**
 * It asks for the products every time, because they change. Without products,
 * as for someone with a share link, items keep their colour and have the names
 * of their models, and a box has no photo. That visitor gets the custom models in
 * another way.
 */
export function itemLooks(
    library: readonly Pick<LibraryModel, 'id' | 'name' | 'tintable'>[],
    products: () => ProductsById = () => new Map(),
    customOf: CustomOf = (item) => customModelOf(item, products()),
): ItemLooks {
    const models = new Map(library.map((model) => [model.id, model]));

    return {
        nameOf: (item) => itemNameOf(item, models, products()),
        tintOf: (item) => (customOf(item) ? undefined : tintOf(item, models)),
        photoOf: (item) =>
            customOf(item) ? undefined : photoOnBox(item, products()),
        customOf,
    };
}

/**
 * A new item for a product, at its exact size. It shows the custom model of the
 * product when there is one, and has a model of the library to go back to. It
 * still needs its place.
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
        ...(product.customModel ? { modelSource: 'custom' as const } : {}),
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
 * The same item with another model of the library. Its size, its product and its colour stay.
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
            (item.libraryModelId !== model.id || item.modelSource) &&
            canHaveModel(item, model),
    )
        ? items.map((item) =>
              item.id === id
                  ? {
                        ...withoutSource(item),
                        libraryModelId: model.id,
                        // The box stands or hangs like what it takes the place of.
                        ...(model.id === BOX_ID ? {} : { mount: model.mount }),
                    }
                  : item,
          )
        : items;
}

function withoutSource(item: Item): Item {
    const next = { ...item };

    delete next.modelSource;

    return next;
}

/**
 * The same item with the custom model of its product. Its library model stays
 * and gives its limits. The same list comes back when it shows it already.
 */
export function showCustomModel(items: Item[], id: string): Item[] {
    return items.some((item) => item.id === id && !item.modelSource)
        ? items.map((item) =>
              item.id === id ? { ...item, modelSource: 'custom' } : item,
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
