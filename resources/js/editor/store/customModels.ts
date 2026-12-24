import { shallowRef } from 'vue';
import { t } from '../../lib/i18n.ts';
import type { Item } from '../model/items.ts';
import type { Product } from '../model/product.ts';
import { showCustomModel } from '../model/productItem.ts';
import type { HomeStore } from './homeStore.ts';

/** What the panel of an item shows about the custom model of its product. */
export type CustomModelState = {
    /** It is being built. */
    working: boolean;
    problem: string | undefined;
    /** Why it cannot be built now. */
    disabledReason: string | undefined;
    /** The answer cannot be used, so the next press costs another call. */
    needsAnotherCall: boolean;
};

export type CustomModels = {
    stateOf: (product: Product) => CustomModelState;
    /** Build the model of the product of this item, and show it. */
    build: (item: Item, product: Product) => Promise<void>;
};

/** A call of `useAiCall`, for the route that asks about a product. */
export type PartsCall = {
    problem: Readonly<{ value: string | undefined }>;
    failure: Readonly<{ value: string | undefined }>;
    ask: (
        productId: number,
        again: boolean,
    ) => Promise<Record<string, unknown> | undefined>;
};

/** The product with its custom model, or why the server refused the answer. */
export type BuildAnswer = { product: Product } | { refused: string };

/**
 * It lives as long as the page, so a model is built while the user selects other
 * things. The new model belongs to the product, so undo does not take it away.
 * That the item shows it is a step like every other.
 */
export function createCustomModels({
    store,
    call,
    save,
    confirm,
    onReady,
    whenReleased,
}: {
    store: Pick<HomeStore, 'run' | 'products'>;
    call: PartsCall;
    save: (productId: number) => Promise<BuildAnswer>;
    /** Whether the user agrees to another call. */
    confirm: () => boolean;
    /** The model is there, but the item is not in the variant that is open. */
    onReady: (product: Product) => void;
    /** Resolves when nothing is being dragged. */
    whenReleased: () => Promise<void>;
}): CustomModels {
    const buildingId = shallowRef<number>();
    const last = shallowRef<{
        productId: number;
        problem?: string;
        isUnusable: boolean;
    }>();

    const outcomeOf = ({ id }: Product) =>
        last.value?.productId === id ? last.value : undefined;

    /** The server keeps the answer. It is not used from here. */
    const buildOne = async (productId: number, again: boolean) => {
        const answer = await call.ask(productId, again);

        if (!answer) {
            const isUnusable = call.failure.value === 'wrong_shape';

            return {
                problem: isUnusable
                    ? t('custom_model.refused')
                    : t('custom_model.not_built', {
                          reason: call.problem.value ?? t('ai.failed'),
                      }),
                isUnusable,
            };
        }

        try {
            const saved = await save(productId);

            return 'refused' in saved
                ? { problem: saved.refused, isUnusable: true }
                : saved;
        } catch {
            return { problem: t('custom_model.failed'), isUnusable: false };
        }
    };

    const hasProduct = (id: number) => store.products.byId.value.has(id);

    return {
        stateOf(product) {
            const outcome = outcomeOf(product);
            const working = buildingId.value === product.id;

            return {
                working,
                problem: outcome?.problem,
                needsAnotherCall: outcome?.isUnusable === true,
                disabledReason: !product.photoUrl
                    ? t('custom_model.needs_photo')
                    : buildingId.value !== undefined && !working
                      ? t('custom_model.other_product')
                      : undefined,
            };
        },
        async build(item, { id }) {
            const again = last.value?.productId === id && last.value.isUnusable;

            if (buildingId.value !== undefined || (again && !confirm())) {
                return;
            }

            buildingId.value = id;
            last.value = undefined;

            const result = await buildOne(id, again);

            await whenReleased();
            buildingId.value = undefined;

            // The product can have been deleted in the meantime.
            if (!hasProduct(id)) {
                return;
            }

            if ('problem' in result) {
                last.value = { productId: id, ...result };

                return;
            }

            store.products.put(result.product);

            let isThere = false;

            store.run(({ items }) => {
                isThere = items.some(
                    (one) => one.id === item.id && one.productId === id,
                );

                return isThere
                    ? { items: showCustomModel(items, item.id) }
                    : {};
            });

            if (!isThere) {
                onReady(result.product);
            }
        },
    };
}
