import type { UrlMethodPair } from '@inertiajs/core';
import { http } from '@inertiajs/vue3';
import type { SaveAnswer } from '@/editor/store/autosave';

const TIMEOUT_MS = 30_000;

/** Statuses that sending the same document again cannot change. */
const REFUSED = [403, 404, 413, 422];

/** Send one save and turn whatever comes back into an answer. */
export async function sendDocument(
    { url, method }: UrlMethodPair,
    body: Record<string, unknown>,
): Promise<SaveAnswer> {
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
        const { version } = JSON.parse(data) as { version?: unknown };

        return typeof version === 'number'
            ? { result: 'saved', version }
            : { result: 'failed' };
    } catch (error) {
        const status = (error as { response?: { status?: number } }).response
            ?.status;

        if (status === 409) {
            return { result: 'conflict' };
        }

        return {
            result:
                status !== undefined && REFUSED.includes(status)
                    ? 'refused'
                    : 'failed',
        };
    }
}
