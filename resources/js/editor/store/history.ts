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
};

export type HistoryState = { canUndo: boolean; canRedo: boolean };

type Step<T> = { before: T; after: T; group?: symbol };

/**
 * Undo and redo for documents that are replaced and never changed in place. A
 * step keeps the documents from before and after it, so every command can be
 * reversed without code of its own. Unchanged parts are shared between steps.
 */
export function createHistory<T extends object>(
    initial: T,
    onChange: (current: T, state: HistoryState) => void,
): History<T> {
    let current = initial;
    let done: Step<T>[] = [];
    let undone: Step<T>[] = [];

    const show = (documents: T) => {
        current = documents;
        onChange(current, {
            canUndo: done.length > 0,
            canRedo: undone.length > 0,
        });
    };

    return {
        run(command, group) {
            const after = { ...current, ...command(current) };

            if (isSame(current, after)) {
                return false;
            }

            const last = done.at(-1);
            const continues = group !== undefined && last?.group === group;
            const before = continues ? last.before : current;

            if (continues) {
                done = done.slice(0, -1);
            }

            // A drag that ends where it began leaves no step.
            if (!isSame(before, after)) {
                done = [...done, { before, after, group }];
            }

            undone = [];
            show(after);

            return true;
        },
        undo() {
            const step = done.at(-1);

            if (!step) {
                return false;
            }

            done = done.slice(0, -1);
            undone = [...undone, step];
            show(step.before);

            return true;
        },
        redo() {
            const step = undone.at(-1);

            if (!step) {
                return false;
            }

            undone = undone.slice(0, -1);
            done = [...done, step];
            show(step.after);

            return true;
        },
        cancel(group) {
            const step = done.at(-1);

            if (step?.group !== group) {
                return false;
            }

            done = done.slice(0, -1);
            show(step.before);

            return true;
        },
        replace(key, value) {
            const replaceIn = (steps: Step<T>[]) =>
                steps
                    .map((step) => ({
                        ...step,
                        before: { ...step.before, [key]: value },
                        after: { ...step.after, [key]: value },
                    }))
                    .filter(({ before, after }) => !isSame(before, after));

            done = replaceIn(done);
            undone = replaceIn(undone);
            show({ ...current, [key]: value });
        },
    };
}

function isSame<T extends object>(a: T, b: T): boolean {
    return (Object.keys(b) as (keyof T)[]).every((key) => a[key] === b[key]);
}
