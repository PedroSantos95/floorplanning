import type { UrlMethodPair } from '@inertiajs/core';
import { http } from '@inertiajs/vue3';
import type { SaveAnswer } from '@/editor/store/autosave';

const TIMEOUT_MS = 30_000;

/** Statuses that sending the same document again cannot change. */
const REFUSED = [403, 404, 413, 422];

/** Send one save of a document that has a version. */
export function sendDocument(
    to: UrlMethodPair,
    body: Record<string, unknown>,
): Promise<SaveAnswer> {
    return send(to, body, (data) => {
        const { version } = JSON.parse(data) as { version?: unknown };

        return typeof version === 'number'
            ? { result: 'saved', version }
            : { result: 'failed' };
    });
}

/** Send one save of something without versions, where the last one wins. */
export function sendUnversioned(
    to: UrlMethodPair,
    body: Record<string, unknown>,
): Promise<SaveAnswer> {
    return send(to, body, () => ({ result: 'saved', version: 0 }));
}

/** Turn whatever comes back into an answer. */
async function send(
    { url, method }: UrlMethodPair,
    body: Record<string, unknown>,
    read: (data: string) => SaveAnswer,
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

        return read(data);
    } catch (error) {
        const { status } = responseOf(error);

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

/** What the server answered, when it did. */
export function responseOf(error: unknown): { status?: number; data?: string } {
    return (
        (error as { response?: { status?: number; data?: string } }).response ??
        {}
    );
}

/** The message for the user in such an answer. */
export function messageIn(data: string | undefined): string | undefined {
    try {
        const { message } = JSON.parse(data ?? '') as { message?: unknown };

        return typeof message === 'string' ? message : undefined;
    } catch {
        return undefined;
    }
}
