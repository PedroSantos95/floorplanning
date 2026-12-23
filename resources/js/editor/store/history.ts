/**
 * A change to the documents. It receives the current ones and returns new
 * versions of those it changes. It must never change a document in place.
 */
export type Command<T extends object> = (current: T) => Partial<T>;

export type History<T extends object> = {
    /**
     * Apply a command and remember it as one step. Commands that are run one
     * after the other with the same `group` become one step, for example all
     * the moves of one drag.
     *
     * @returns whether anything changed.
     */
    run: (command: Command<T>, group?: symbol) => boolean;
    undo: () => boolean;
    redo: () => boolean;
    /** Take back a group that is the last step, without leaving a redo. */
    cancel: (group: symbol) => boolean;
    /**
     * Give one document this value now and in every step, for a change that
     * cannot be undone. Steps that changed only that document go away.
     */
    replace: <K extends keyof T>(key: K, value: T[K]) => void;
    /**
     * Go on with other documents in the place of `ownKeys`, and with the steps
     * that belong to them. Returns the steps of those that were there.
     */
    exchange: (own: Partial<T>, steps?: Steps<T>) => Steps<T>;
};

export type HistoryState = { canUndo: boolean; canRedo: boolean };

/** The part of a step that changed the shared documents, or the own ones. */
type Step<T> = {
    before: Partial<T>;
    after: Partial<T>;
    group?: symbol;
    /**
     * When it was last done or undone. Both parts of one step have the same
     * time, and no two steps share one.
     */
    time: number;
};

/** What can be undone and redone in one set of documents. */
export type Steps<T> = {
    readonly done: readonly Step<T>[];
    readonly undone: readonly Step<T>[];
};

const NO_STEPS = { done: [], undone: [] };

/**
 * Undo and redo for documents that are replaced and never changed in place. A
 * step keeps the documents from before and after it, so every command can be
 * reversed without code of its own. Unchanged parts are shared between steps.
 *
 * Documents in `ownKeys` can be exchanged for others, as when another variant
 * is opened. They have steps of their own, apart from those of the documents
 * that stay. Undo takes back the latest step of the two. A command that changed
 * both is one step for as long as both parts are there and the latest.
 */
export function createHistory<T extends object>(
    initial: T,
    onChange: (current: T, state: HistoryState) => void,
    ownKeys: readonly (keyof T)[] = [],
): History<T> {
    const allKeys = Object.keys(initial) as (keyof T)[];
    const keys = {
        shared: allKeys.filter((key) => !ownKeys.includes(key)),
        own: ownKeys,
    };
    const parts = ['shared', 'own'] as const;

    let current = initial;
    let steps: Record<(typeof parts)[number], Steps<T>> = {
        shared: NO_STEPS,
        own: NO_STEPS,
    };
    let clock = 0;

    const show = (documents: Partial<T>) => {
        current = { ...current, ...documents };
        onChange(current, {
            canUndo: parts.some((part) => steps[part].done.length > 0),
            canRedo: parts.some((part) => steps[part].undone.length > 0),
        });
    };

    /** The time of the latest step, and the parts that have it. */
    const latest = (list: keyof Steps<T>) => {
        const times = parts.map((part) => steps[part][list].at(-1)?.time ?? 0);
        const time = Math.max(...times);

        return {
            time,
            parts: time > 0 ? parts.filter((_, i) => times[i] === time) : [],
        };
    };

    /** Take the latest step from one list to the other one. */
    const move = (
        from: keyof Steps<T>,
        to: keyof Steps<T>,
        shows: 'before' | 'after',
    ): boolean => {
        const moved = latest(from).parts;
        const time = ++clock;
        let documents: Partial<T> = {};

        for (const part of moved) {
            const step = steps[part][from].at(-1)!;

            documents = { ...documents, ...step[shows] };
            steps = {
                ...steps,
                [part]: {
                    [from]: steps[part][from].slice(0, -1),
                    [to]: [...steps[part][to], { ...step, time }],
                },
            };
        }

        if (moved.length > 0) {
            show(documents);
        }

        return moved.length > 0;
    };

    return {
        run(command, group) {
            const after = { ...current, ...command(current) };

            if (isSame(current, after)) {
                return false;
            }

            const last = latest('done');
            const continues =
                group !== undefined &&
                last.parts.some(
                    (part) => steps[part].done.at(-1)?.group === group,
                );
            const time = continues ? last.time : ++clock;

            for (const part of parts) {
                const { done } = steps[part];
                const joined =
                    continues && last.parts.includes(part)
                        ? done.at(-1)
                        : undefined;
                const step = {
                    before: joined?.before ?? pick(current, keys[part]),
                    after: pick(after, keys[part]),
                    group,
                    time,
                };
                const earlier = joined ? done.slice(0, -1) : done;

                steps = {
                    ...steps,
                    [part]: {
                        // A drag that ends where it began leaves no step.
                        done: isSame(step.before, step.after)
                            ? earlier
                            : [...earlier, step],
                        undone: [],
                    },
                };
            }

            show(after);

            return true;
        },
        undo: () => move('done', 'undone', 'before'),
        redo: () => move('undone', 'done', 'after'),
        cancel(group) {
            const cancelled = latest('done').parts.filter(
                (part) => steps[part].done.at(-1)?.group === group,
            );
            let documents: Partial<T> = {};

            for (const part of cancelled) {
                const { done, undone } = steps[part];

                documents = { ...documents, ...done.at(-1)!.before };
                steps = {
                    ...steps,
                    [part]: { done: done.slice(0, -1), undone },
                };
            }

            if (cancelled.length > 0) {
                show(documents);
            }

            return cancelled.length > 0;
        },
        replace(key, value) {
            const part = ownKeys.includes(key) ? 'own' : 'shared';
            const replaceIn = (list: readonly Step<T>[]) =>
                list
                    .map((step) => ({
                        ...step,
                        before: { ...step.before, [key]: value },
                        after: { ...step.after, [key]: value },
                    }))
                    .filter(({ before, after }) => !isSame(before, after));

            steps = {
                ...steps,
                [part]: {
                    done: replaceIn(steps[part].done),
                    undone: replaceIn(steps[part].undone),
                },
            };
            show({ [key]: value } as unknown as Partial<T>);
        },
        exchange(own, next = NO_STEPS) {
            const before = steps.own;

            steps = { ...steps, own: next };
            show(own);

            return before;
        },
    };
}

function pick<T extends object>(from: T, keys: readonly (keyof T)[]) {
    return Object.fromEntries(
        keys.map((key) => [key, from[key]]),
    ) as Partial<T>;
}

function isSame<T extends object>(a: T, b: T): boolean {
    return (Object.keys(b) as (keyof T)[]).every((key) => a[key] === b[key]);
}
