import type { UrlMethodPair } from '@inertiajs/core';
import { http } from '@inertiajs/vue3';
import { onScopeDispose, readonly, ref } from 'vue';
import { AiCallError, followAiCall } from '@/lib/aiCall';
import type { AiCall, AiReply } from '@/lib/aiCall';
import { t } from '@/lib/i18n';
import { show } from '@/routes/ai/calls';

const TIMEOUT_MS = 30_000;

/**
 * One AI call that a button starts. Give `working` and `problem` to an
 * `AiButton`. The page stays usable, and the call goes on when the user leaves:
 * its answer is there at the next press.
 */
export function useAiCall() {
    const working = ref(false);
    const problem = ref<string>();
    /** Why the call itself failed, one of `App\Ai\AiFailure`. */
    const failure = ref<string>();
    const left = new AbortController();

    onScopeDispose(() => left.abort());

    /**
     * Send the request of a feature that answers with `AiCall::forBrowser()`,
     * and wait for the answer. Gives nothing when there is none: `problem` then
     * says why.
     */
    async function ask(
        to: UrlMethodPair,
        body: Record<string, unknown> = {},
    ): Promise<Record<string, unknown> | undefined> {
        if (working.value) {
            return undefined;
        }

        working.value = true;
        problem.value = undefined;
        failure.value = undefined;

        try {
            return await followAiCall({
                start: () => start(to, body),
                look,
                failed: t('ai.failed'),
                signal: left.signal,
            });
        } catch (error) {
            if (!left.signal.aborted) {
                problem.value = (error as Error).message;
                failure.value =
                    error instanceof AiCallError
                        ? (error.failure ?? undefined)
                        : undefined;
            }

            return undefined;
        } finally {
            working.value = false;
        }
    }

    return {
        working: readonly(working),
        problem: readonly(problem),
        failure: readonly(failure),
        ask,
    };
}

async function start(
    to: UrlMethodPair,
    body: Record<string, unknown>,
): Promise<AiReply> {
    try {
        return { call: await send(to, body) };
    } catch (error) {
        const response = (
            error as { response?: { status: number; data: string } }
        ).response;

        // The server says in words why it refused.
        if (response?.status === 409 || response?.status === 422) {
            return {
                refused: (JSON.parse(response.data) as { message: string })
                    .message,
            };
        }

        throw error;
    }
}

function look(id: number): Promise<AiCall> {
    return send(show(id));
}

async function send(
    { url, method }: UrlMethodPair,
    body?: Record<string, unknown>,
): Promise<AiCall> {
    const { data } = await http.getClient().request({
        url,
        method,
        data: body && JSON.stringify(body),
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    return JSON.parse(data) as AiCall;
}
