export type SaveStatus = 'saved' | 'saving' | 'not_saved';

/**
 * Why the last save did not work.
 * - `conflict`: the stored version is newer. Only a reload helps.
 * - `refused`: the server did not accept the document. The next change is sent.
 * - `failed`: no usable answer. The same save is sent again after a while.
 */
export type SaveProblem = 'conflict' | 'refused' | 'failed';

export type SaveState = { status: SaveStatus; problem?: SaveProblem };

export type SaveAnswer =
    | { result: 'saved'; version: number }
    | { result: SaveProblem };

export type AutosaveOptions<T> = {
    /** The stored version that the first save starts from. */
    version: number;
    /** Send one save. It must not reject. */
    send: (document: T, version: number) => Promise<SaveAnswer>;
    onState: (state: SaveState) => void;
    onSaved?: (document: T, version: number) => void;
    /** How long the user must stop editing before a save, in milliseconds. */
    delay?: number;
    retryDelay?: number;
};

export type Autosave<T> = {
    change: (document: T) => void;
    /**
     * Save now instead of shortly. Resolves once everything is saved, also what
     * changes meanwhile, or with false as soon as a save does not work.
     */
    flush: () => Promise<boolean>;
    dispose: () => void;
};

/**
 * Save a document shortly after its last change, one request at a time, each
 * with the version the one before it returned.
 *
 * Give every change as a new object. A document that was handed over must not
 * be changed afterwards.
 */
export function createAutosave<T>({
    version,
    send,
    onState,
    onSaved,
    delay = 800,
    retryDelay = 5000,
}: AutosaveOptions<T>): Autosave<T> {
    let unsaved: { document: T } | undefined;
    let problem: SaveProblem | undefined;
    let sending = false;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let waiting: ((isSaved: boolean) => void)[] = [];

    let reported: SaveState = { status: 'saved' };

    /** A drag changes the document all the time, but not its state. */
    const report = () => {
        const status = sending ? 'saving' : unsaved ? 'not_saved' : 'saved';

        if (status !== reported.status || problem !== reported.problem) {
            reported = { status, problem };
            onState(reported);
        }
    };

    const endWaiting = (isSaved: boolean) => {
        const waited = waiting;

        waiting = [];
        waited.forEach((resolve) => resolve(isSaved));
    };

    const schedule = (milliseconds: number) => {
        clearTimeout(timer);
        timer = setTimeout(() => void save(), milliseconds);
    };

    const save = async () => {
        const current = unsaved;

        if (!current) {
            return;
        }

        sending = true;
        report();

        const answer = await send(current.document, version);

        sending = false;

        if (disposed) {
            return;
        }

        if (answer.result === 'saved') {
            version = answer.version;
            problem = undefined;

            if (unsaved === current) {
                unsaved = undefined;
            }

            onSaved?.(current.document, version);
        } else {
            problem = answer.result;
        }

        const changedMeanwhile = unsaved !== undefined && unsaved !== current;

        if (problem || !unsaved) {
            endWaiting(!problem);
        }

        if (problem !== 'conflict' && changedMeanwhile) {
            schedule(waiting.length > 0 ? 0 : delay);
        } else if (problem === 'failed') {
            schedule(retryDelay);
        }

        report();
    };

    return {
        change(document) {
            unsaved = { document };

            // After a conflict nothing is sent any more, and a running save
            // picks up the change when it ends.
            if (!sending && problem !== 'conflict') {
                schedule(delay);
            }

            report();
        },
        flush() {
            if (disposed || !unsaved || problem === 'conflict') {
                return Promise.resolve(!disposed && !unsaved);
            }

            const saved = new Promise<boolean>((resolve) =>
                waiting.push(resolve),
            );

            if (!sending) {
                clearTimeout(timer);
                void save();
            }

            return saved;
        },
        dispose() {
            disposed = true;
            clearTimeout(timer);
            endWaiting(false);
        },
    };
}

/** One state for several documents: the least finished one counts. */
export function combineSaveStates(states: SaveState[]): SaveState {
    const statuses = states.map(({ status }) => status);
    const problems = states.map(({ problem }) => problem);

    return {
        status:
            (['saving', 'not_saved'] as const).find((status) =>
                statuses.includes(status),
            ) ?? 'saved',
        problem: (['conflict', 'refused', 'failed'] as const).find((problem) =>
            problems.includes(problem),
        ),
    };
}
