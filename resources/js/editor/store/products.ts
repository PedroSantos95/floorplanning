import type { UrlMethodPair } from '@inertiajs/core';
import { http } from '@inertiajs/vue3';
import type { Product, ProductReading } from '@/editor/model/product';
import type { BuildAnswer } from '@/editor/store/customModels';
import { destroy, read, store, update } from '@/routes/products';
import { build } from '@/routes/products/parts-list';
import { update as savePrice } from '@/routes/products/price';

/** Longer than the server takes for a slow page and its photo. */
const TIMEOUT_MS = 40_000;

/** The longest side of an uploaded photo. The server makes it smaller still. */
const UPLOAD_SIDE = 1600;

export type ReadAnswer =
    | { status: 'read'; reading: ProductReading }
    | { status: 'stored'; product: Product }
    | { status: 'failed'; reason: string };

export type SaveProductAnswer =
    | { product: Product }
    | { errors: Record<string, string[]> };

/** What the user has confirmed. */
export type ProductForm = {
    name: string;
    price: number | null;
    currency: string | null;
    width: number;
    depth: number;
    height: number;
    colour: string | null;
    category: string | null;
    photo: File | null;
    withoutPhoto: boolean;
};

/**
 * Read the page at an address. A page that was read before is fetched again
 * only with `again`.
 */
export async function readProduct(
    url: string,
    again: boolean,
): Promise<ReadAnswer> {
    return JSON.parse(await send(read(), { url, again })) as ReadAnswer;
}

/** Save a new product, with the address of its page when it has one. */
export function createProduct(
    form: ProductForm,
    url: string | null,
): Promise<SaveProductAnswer> {
    return save(store(), { ...form, url });
}

/** Change a product, by hand or after its page was read again. */
export function updateProduct(
    id: number,
    form: ProductForm,
    isReadAgain: boolean,
): Promise<SaveProductAnswer> {
    // PHP reads the files of a POST only.
    return save(
        { url: update(id).url, method: 'post' },
        { ...form, isReadAgain, _method: 'put' },
    );
}

/** Change only the price, by hand or to what the page says now. */
export async function updatePrice(
    id: number,
    price: Pick<Product, 'price' | 'currency'>,
    isReadAgain: boolean,
): Promise<Product> {
    const answer = await send(savePrice(id), { ...price, isReadAgain });

    return (JSON.parse(answer) as { product: Product }).product;
}

export async function deleteProduct(id: number): Promise<void> {
    await send(destroy(id));
}

/** Give a product the custom model of the answer that the server has. */
export async function buildCustomModel(id: number): Promise<BuildAnswer> {
    try {
        return JSON.parse(await send(build(id))) as { product: Product };
    } catch (error) {
        if (statusOf(error) === 422) {
            const { data } = (error as { response: { data: string } }).response;

            return {
                refused: (JSON.parse(data) as { message: string }).message,
            };
        }

        throw error;
    }
}

/** The status of the answer that made a request fail, if there was one. */
export function statusOf(error: unknown): number | undefined {
    return (error as { response?: { status?: number } }).response?.status;
}

async function save(
    to: UrlMethodPair,
    values: Record<string, string | number | boolean | File | null>,
): Promise<SaveProductAnswer> {
    const body = new FormData();

    for (const [key, value] of Object.entries(values)) {
        if (value instanceof File) {
            body.set(key, await shrink(value));
        } else if (value !== null) {
            body.set(
                key,
                typeof value === 'boolean'
                    ? value
                        ? '1'
                        : '0'
                    : String(value),
            );
        }
    }

    try {
        return JSON.parse(await send(to, body)) as { product: Product };
    } catch (error) {
        if (statusOf(error) === 422) {
            const { data } = (error as { response: { data: string } }).response;

            return JSON.parse(data) as { errors: Record<string, string[]> };
        }

        throw error;
    }
}

async function send(
    { url, method }: UrlMethodPair,
    body?: FormData | Record<string, unknown>,
): Promise<string> {
    const { data } = await http.getClient().request({
        url,
        method,
        data: body,
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    return data;
}

/** A photo from a phone is larger than an upload may be. */
async function shrink(file: File): Promise<Blob> {
    try {
        const picture = await createImageBitmap(file);
        const scale = Math.min(
            1,
            UPLOAD_SIDE / Math.max(picture.width, picture.height),
        );
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(picture.width * scale));
        canvas.height = Math.max(1, Math.round(picture.height * scale));
        canvas
            .getContext('2d')
            ?.drawImage(picture, 0, 0, canvas.width, canvas.height);
        picture.close();

        return await new Promise((resolve) =>
            canvas.toBlob((blob) => resolve(blob ?? file), 'image/webp', 0.9),
        );
    } catch {
        // The server says what is wrong with it.
        return file;
    }
}
