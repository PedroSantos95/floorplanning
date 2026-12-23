/** A call to the AI, as `AiCall::forBrowser()` describes it. */
export type AiCall = {
    id: number;
    status: 'waiting' | 'running' | 'done' | 'failed';
    /** Has the shape the feature asked for. Only when the status is `done`. */
    answer: Record<string, unknown> | null;
    /** Why it failed, one of `App\Ai\AiFailure`. */
    failure: string | null;
    /** The same for the user. */
    message: string | null;
};

/** What a request for a call gave: the call, or why there is none. */
export type AiReply = { call: AiCall } | { refused: string };

/** A call that ended without an answer. */
export class AiCallError extends Error {
    readonly failure: string | null;

    constructor(message: string, failure: string | null) {
        super(message);
        this.failure = failure;
    }
}

const LOOK_AGAIN_AFTER_MS = 1000;

/** So many times in a row without a reply, and the page stops looking. */
const MOST_FAILURES = 10;

/**
 * Wait until a call is finished and give its answer.
 *
 * `start` is sent once and never again by itself, because each time can cost a
 * call. `look` only reads, so it is repeated.
 *
 * @throws Error with a text for the user when there is no answer
 */
export async function followAiCall(options: {
    start: () => Promise<AiReply>;
    look: (id: number) => Promise<AiCall>;
    failed: string;
    signal: AbortSignal;
}): Promise<Record<string, unknown>> {
    const { start, look, failed, signal } = options;
    const reply = await start().catch(() => ({ refused: failed }));

    if ('refused' in reply) {
        throw new Error(reply.refused);
    }

    let { call } = reply;
    let failures = 0;

    while (call.status === 'waiting' || call.status === 'running') {
        await pause(LOOK_AGAIN_AFTER_MS);
        signal.throwIfAborted();

        try {
            call = await look(call.id);
            failures = 0;
        } catch {
            failures += 1;

            if (failures === MOST_FAILURES) {
                throw new Error(failed);
            }
        }
    }

    signal.throwIfAborted();

    if (call.status === 'failed' || call.answer === null) {
        throw new AiCallError(call.message ?? failed, call.failure);
    }

    return call.answer;
}

function pause(milliseconds: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
