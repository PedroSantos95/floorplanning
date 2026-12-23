export type Frames = {
    /** Draw one frame soon. Asking again before that changes nothing. */
    request: () => void;
    /** While paused nothing is drawn. What was asked for comes afterwards. */
    setPaused: (paused: boolean) => void;
    dispose: () => void;
};

/**
 * Draws a frame when something asks for one. There is no permanent loop: to
 * draw continuously, ask for the next frame while drawing this one.
 */
export function createFrames(draw: () => void): Frames {
    let isPaused = false;
    let isWanted = false;
    let frame: number | undefined;

    const cancel = () => {
        if (frame !== undefined) {
            cancelAnimationFrame(frame);
            frame = undefined;
        }
    };

    const schedule = () => {
        if (isWanted && !isPaused) {
            frame ??= requestAnimationFrame(() => {
                frame = undefined;
                isWanted = false;
                draw();
            });
        }
    };

    return {
        request() {
            isWanted = true;
            schedule();
        },
        setPaused(paused) {
            isPaused = paused;

            if (paused) {
                cancel();
            } else {
                schedule();
            }
        },
        dispose() {
            isPaused = true;
            cancel();
        },
    };
}
