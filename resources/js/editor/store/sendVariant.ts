import type { UrlMethodPair } from '@inertiajs/core';
import { http } from '@inertiajs/vue3';
import type { Variant } from '@/editor/model/items';
import {
    messageIn,
    responseOf,
    sendDocument,
    sendUnversioned,
} from '@/editor/store/sendDocument';
import type { VariantRequests } from '@/editor/store/variants';
import { t } from '@/lib/i18n';
import {
    destroy,
    duplicate,
    open,
    store,
    update,
} from '@/routes/homes/variants';
import { save as saveDismissals } from '@/routes/homes/variants/dismissals';
import { save as saveItems } from '@/routes/homes/variants/items';
import { save as saveOwned } from '@/routes/homes/variants/owned';

const TIMEOUT_MS = 30_000;

export type Answer = { data: string } | { problem: string; status?: number };

/** What the editor asks the server about the variants of one home. */
export function variantRequests(home: number): VariantRequests {
    return {
        saveItems: (variant, items, version) =>
            sendDocument(saveItems({ home, variant }), { version, items }),
        saveDismissals: (variant, dismissals, version) =>
            sendDocument(saveDismissals({ home, variant }), {
                version,
                dismissals,
            }),
        saveOwned: (variant, owned, version) =>
            sendDocument(saveOwned({ home, variant }), { version, owned }),
        async add(copyOf) {
            const answer = await send(
                copyOf === undefined
                    ? store(home)
                    : duplicate({ home, variant: copyOf }),
            );

            return 'problem' in answer
                ? answer
                : (JSON.parse(answer.data) as { variant: Variant });
        },
        async rename(variant, name) {
            const answer = await send(update({ home, variant }), { name });

            return 'problem' in answer ? answer.problem : undefined;
        },
        async remove(variant) {
            const answer = await send(destroy({ home, variant }));

            // It may have been deleted in another tab.
            return 'problem' in answer && answer.status !== 404
                ? answer.problem
                : undefined;
        },
        rememberOpen: (variant) => sendUnversioned(open({ home, variant }), {}),
    };
}

/** Send a request about a home that has no version. It never rejects. */
export async function send(
    { url, method }: UrlMethodPair,
    body: Record<string, unknown> = {},
): Promise<Answer> {
    try {
        const { data } = await http.getClient().request({
            url,
            method,
            data: JSON.stringify(body),
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        return { data };
    } catch (error) {
        const { status, data } = responseOf(error);

        return {
            status,
            problem:
                (status === 409 || status === 422
                    ? messageIn(data)
                    : undefined) ?? t('variants.failed'),
        };
    }
}
