/** Where a camera is and what it looks at, in the scene. */
export type CameraPose = {
    position: readonly [number, number, number];
    target: readonly [number, number, number];
    /** The user has moved it, so it does not step back by itself any more. */
    isTakenOver: boolean;
};

/** Cameras that move together. Whichever moves, the others follow. */
export type CameraLink = {
    join: (follow: (pose: CameraPose) => void) => {
        moved: (pose: CameraPose) => void;
        leave: () => void;
    };
};

/** One camera for several views. A view that joins takes the place there is. */
export function createCameraLink(): CameraLink {
    const members = new Set<(pose: CameraPose) => void>();
    let last: CameraPose | undefined;

    return {
        join(follow) {
            members.add(follow);

            if (last) {
                follow(last);
            }

            return {
                moved(pose) {
                    last = pose;
                    members.forEach((other) => {
                        if (other !== follow) {
                            other(pose);
                        }
                    });
                },
                leave: () => void members.delete(follow),
            };
        },
    };
}
