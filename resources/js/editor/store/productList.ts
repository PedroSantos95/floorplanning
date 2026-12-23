import type { ComputedRef, ShallowRef } from 'vue';
import { computed, shallowReadonly, shallowRef } from 'vue';
import type { Product } from '../model/product.ts';
import { mainColour, namedColour } from '../model/productColour.ts';
import type { ProductsById } from '../model/productItem.ts';

export type ProductList = {
    /** The last one saved is the first. */
    products: Readonly<ShallowRef<Product[]>>;
    byId: ComputedRef<ProductsById>;
    /** A product was saved. */
    put: (product: Product) => void;
    /** A product was deleted. */
    remove: (id: number) => void;
    /** Its colour as far as it is known now, see `findColour`. */
    colourOf: (product: Product) => string | undefined;
    /**
     * The colour of a product: what the shop calls it, or else the main colour
     * of its photo. The photo is looked at in the browser and once.
     */
    findColour: (product: Product) => Promise<string | undefined>;
};

/** The products of the user, for the library, the items and both views. */
export function createProductList(
    initial: readonly Product[],
    {
        onChange,
        colourOfPhoto = readPhoto,
    }: {
        onChange?: (products: Product[]) => void;
        colourOfPhoto?: (url: string) => Promise<string | undefined>;
    } = {},
): ProductList {
    const products = shallowRef([...initial]);
    const byPhoto = new Map<string, string | undefined>();

    const change = (next: Product[]) => {
        products.value = next;
        onChange?.(next);
    };

    const colourOf = ({ colour, photoUrl }: Product) =>
        namedColour(colour) ?? byPhoto.get(photoUrl ?? '');

    return {
        products: shallowReadonly(products),
        byId: computed(
            () => new Map(products.value.map((one) => [one.id, one])),
        ),
        put(product) {
            const others = products.value.filter(({ id }) => id !== product.id);

            change(
                others.length < products.value.length
                    ? products.value.map((one) =>
                          one.id === product.id ? product : one,
                      )
                    : [product, ...others],
            );
        },
        remove(id) {
            change(products.value.filter((one) => one.id !== id));
        },
        colourOf,
        async findColour(product) {
            const { photoUrl } = product;

            if (
                photoUrl &&
                !byPhoto.has(photoUrl) &&
                !namedColour(product.colour)
            ) {
                byPhoto.set(photoUrl, await colourOfPhoto(photoUrl));
            }

            return colourOf(product);
        },
    };
}

/** More pixels do not change the main colour. */
const SIDE = 64;

/** Look at a small copy of a photo. Without a readable photo there is none. */
async function readPhoto(url: string): Promise<string | undefined> {
    try {
        const photo = new Image();
        photo.src = url;
        await photo.decode();

        const scale = Math.min(
            1,
            SIDE / Math.max(photo.naturalWidth, photo.naturalHeight),
        );
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
        const context = canvas.getContext('2d', { willReadFrequently: true });

        context?.drawImage(photo, 0, 0, canvas.width, canvas.height);

        return mainColour(
            context?.getImageData(0, 0, canvas.width, canvas.height).data ?? [],
        );
    } catch {
        return undefined;
    }
}
