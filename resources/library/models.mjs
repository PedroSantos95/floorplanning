/**
 * The shape of every library model, made for this project. Each function gets
 * the default size of the model in millimetres and a kit to add shapes to, see
 * `kit.mjs`. The back is at `-d / 2` and the front at `d / 2`.
 */

/** The places of `count` things side by side in the middle of `width`. */
const spread = (count, width) =>
    Array.from(
        { length: count },
        (_, i) => (width * (i + 0.5)) / count - width / 2,
    );

/** The four corners, `inset` from the edges. */
const corners = (w, d, inset) =>
    [-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => [sx * (w / 2 - inset), sz * (d / 2 - inset)]),
    );

const legs = (
    kit,
    material,
    w,
    d,
    h,
    { inset = 60, bottom = 14, top = 20 } = {},
) => {
    for (const [x, z] of corners(w, d, inset)) {
        kit.cylinder(material, [bottom, top, h], [x, 0, z], 16);
    }
};

// Seats

function sofa(seats, { chaise = 0 } = {}) {
    return ({ w, d, h }, kit) => {
        const arm = 170;
        const back = 210;
        // With a chaise, the sofa itself keeps its depth at the back.
        const deep = chaise ? 900 : d;
        const middle = -d / 2 + deep / 2;
        const front = -d / 2 + deep;
        const inside = w - 2 * arm;
        const seat = inside / seats;
        const soft = { round: 45 };

        kit.box('main', [w, 190, deep], [0, 110, middle], { round: 25 });
        kit.box('main', [w, h - 150, back], [0, 150, -d / 2 + back / 2], soft);

        for (const [i, x] of spread(seats, inside).entries()) {
            const isChaise = chaise > 0 && i === seats - 1;
            const cushion = (isChaise ? d : deep) - back - (isChaise ? 10 : 0);

            kit.box(
                'main',
                [seat - 8, 160, cushion],
                [x, 290, -d / 2 + back + cushion / 2],
                soft,
            );
            kit.box(
                'main',
                [seat - 14, h - 440, 150],
                [x, 430, -d / 2 + back + 95],
                { round: 60, back: 10 },
            );
        }

        kit.box(
            'main',
            [arm, 480, deep],
            [-w / 2 + arm / 2, 130, middle],
            soft,
        );
        kit.box('main', [arm, 480, deep], [w / 2 - arm / 2, 130, middle], soft);

        if (chaise) {
            const x = w / 2 - (arm + seat) / 2;
            const long = d - deep + 100;

            kit.box(
                'main',
                [arm + seat, 190, long],
                [x, 110, d / 2 - long / 2],
                { round: 25 },
            );
            kit.box(
                'main',
                [arm, 160, long],
                [w / 2 - arm / 2, 290, d / 2 - long / 2 - 10],
                soft,
            );
            kit.cylinder(
                'wood',
                [16, 22, 115],
                [w / 2 - 80, 0, d / 2 - 80],
                16,
            );
            kit.cylinder(
                'wood',
                [16, 22, 115],
                [w / 2 - arm - seat + 80, 0, d / 2 - 80],
                16,
            );
        }

        for (const [x, z] of corners(w, deep, 80)) {
            kit.cylinder('wood', [16, 22, 115], [x, 0, z + middle], 16);
        }

        kit.box(
            'accent',
            [380, 360, 110],
            [-inside / 2 + 200, 440, front - deep + back + 235],
            { round: 50, back: 18 },
        );
    };
}

function woodenArmchair({ w, d, h }, kit) {
    const side = w / 2 - 25;

    for (const x of [-side, side]) {
        kit.box('wood', [50, 560, 50], [x, 0, d / 2 - 45], { round: 10 });
        kit.box('wood', [50, 560, 50], [x, 0, -d / 2 + 130], { round: 10 });
        kit.box('wood', [50, 40, d - 60], [x, 555, 0], { round: 14 });
        kit.box('wood', [40, 60, d - 175], [x, 250, 42], { round: 10 });
    }

    kit.box('wood', [w - 60, 60, 40], [0, 250, d / 2 - 60]);
    kit.box('wood', [w - 60, 60, 40], [0, 250, -d / 2 + 130]);
    kit.box('main', [w - 110, 150, d - 170], [0, 300, 40], { round: 45 });
    kit.box('main', [w - 110, h - 390, 150], [0, 410, -d / 2 + 185], {
        round: 50,
        back: 14,
    });
}

function woodenChair({ w, d, h }, kit) {
    const x = w / 2 - 22;
    const z = d / 2 - 22;

    for (const side of [-x, x]) {
        kit.box('main', [36, 440, 36], [side, 0, z - 4], { round: 6 });
        kit.box('main', [36, h, 36], [side, 0, -z + 4], { round: 6 });
        kit.box('main', [24, 40, d - 60], [side, 200, 0]);
    }

    kit.box('main', [w, 32, d - 40], [0, 430, 20], { round: 10 });
    kit.box('main', [w - 60, 60, 24], [0, 370, z - 8]);

    for (const y of [560, 670, 780]) {
        kit.box('main', [w - 60, 60, 20], [0, y, -z + 4], { round: 8 });
    }
}

function upholsteredChair({ w, d, h }, kit) {
    for (const [sx, sz] of [
        [-1, -1],
        [-1, 1],
        [1, -1],
        [1, 1],
    ]) {
        kit.rod(
            'dark',
            11,
            [sx * (w / 2 - 30), 0, sz * (d / 2 - 35)],
            [sx * (w / 2 - 90), 400, sz * (d / 2 - 130)],
        );
    }

    // The ends of the slanted legs stand flat on the floor.
    for (const [x, z] of corners(w, d, 32)) {
        kit.cylinder('dark', [16, 16, 14], [x, 0, z], 12);
    }

    kit.box('main', [w, 90, d - 70], [0, 390, 30], { round: 40 });
    kit.box('main', [w - 30, h - 440, 80], [0, 440, -d / 2 + 115], {
        round: 38,
        back: 9,
    });
}

function officeChair({ w, h }, kit) {
    for (let i = 0; i < 5; i++) {
        const turn = (i * 2 * Math.PI) / 5 + Math.PI / 2;
        const at = (radius, y) => [
            Math.cos(turn) * radius,
            y,
            Math.sin(turn) * radius,
        ];

        kit.rod('dark', 18, at(20, 105), at(w / 2 - 32, 75));
        kit.ball('dark', [30, 30, 30], at(w / 2 - 32, 30));
    }

    kit.cylinder('metal', [28, 28, 330], [0, 90, 0], 20);
    kit.box('dark', [220, 40, 220], [0, 400, 0], { round: 10 });
    kit.box('main', [500, 90, 490], [0, 430, 20], { round: 42 });
    kit.box('dark', [70, 260, 24], [0, 420, -255], { back: 6 });
    kit.box('main', [460, h - 580, 75], [0, 580, -235], {
        round: 36,
        back: 6,
    });

    for (const x of [-275, 275]) {
        kit.box('dark', [30, 220, 40], [x, 440, 0], { round: 8 });
        kit.box('dark', [60, 30, 260], [x, 655, 20], { round: 14 });
    }

    kit.box('dark', [560, 26, 50], [0, 425, 0]);
}

// Beds

function bed(pillows) {
    return ({ w, d, h }, kit) => {
        const inside = w - 60;
        const from = -d / 2 + 60;

        kit.box('wood', [w, h, 50], [0, 0, -d / 2 + 25], { round: 12 });
        kit.box('wood', [w, 200, d - 40], [0, 120, 20], { round: 12 });
        legs(kit, 'wood', w, d, 130, { inset: 70, bottom: 24, top: 28 });
        kit.box('linen', [inside, 220, d - 90], [0, 290, from + (d - 90) / 2], {
            round: 50,
        });
        // The cover hangs a little over the sides of the mattress.
        kit.box(
            'main',
            [w - 20, 200, d - 680],
            [0, 335, d / 2 - 12 - (d - 680) / 2],
            { round: 45 },
        );
        kit.box('linen', [w - 14, 60, 230], [0, 485, -d / 2 + 690], {
            round: 28,
        });

        for (const x of spread(pillows, inside)) {
            kit.box(
                'linen',
                [inside / pillows - 60, 130, 400],
                [x, 490, from + 230],
                { round: 60, back: -8 },
            );
        }
    };
}

// Tables

function table({ top = 32, leg = 60, apron = 80, shelf = 0 } = {}) {
    return ({ w, d, h }, kit) => {
        kit.box('main', [w, top, d], [0, h - top, 0], { round: 8 });

        for (const [x, z] of corners(w, d, leg / 2 + 20)) {
            kit.box('main', [leg, h - top, leg], [x, 0, z], { round: 6 });
        }

        if (apron) {
            const y = h - top - apron;

            for (const side of [-1, 1]) {
                kit.box(
                    'main',
                    [w - 2 * leg, apron, 22],
                    [0, y, side * (d / 2 - 45)],
                );
                kit.box(
                    'main',
                    [22, apron, d - 2 * leg],
                    [side * (w / 2 - 45), y, 0],
                );
            }
        }

        if (shelf) {
            kit.box('main', [w - 60, 20, d - 60], [0, shelf, 0]);
        }
    };
}

function roundTable({ foot, post, top = 30 }) {
    return ({ w, h }, kit) => {
        const r = w / 2;

        kit.turned(
            'main',
            [
                [0, 0],
                [r - 10, 0],
                [r, 8],
                [r, top - 8],
                [r - 8, top],
                [0, top],
            ],
            [0, h - top, 0],
            { sides: 64 },
        );
        kit.turned(
            'dark',
            [
                [0, 0],
                [foot, 0],
                [foot, 12],
                [post + 10, 34],
                [post, 60],
                [post, h - top - 40],
                [post + 50, h - top],
                [0, h - top],
            ],
            [0, 0, 0],
        );
    };
}

function roundCoffeeTable({ w, h }, kit) {
    const r = w / 2;

    kit.cylinder('main', [r, r, 30], [0, h - 30, 0], 64);
    kit.cylinder('main', [r - 110, r - 110, 18], [0, 130, 0], 48);

    for (let i = 0; i < 4; i++) {
        const turn = (i * Math.PI) / 2 + Math.PI / 4;
        const [x, z] = [Math.cos(turn) * (r - 90), Math.sin(turn) * (r - 90)];

        kit.cylinder('main', [16, 22, h - 30], [x, 0, z], 16);
    }
}

function desk(drawers) {
    return ({ w, d, h }, kit) => {
        kit.box('main', [w, 30, d], [0, h - 30, 0], { round: 6 });
        kit.box('main', [w - 80, 320, 20], [0, h - 350, -d / 2 + 10]);

        if (!drawers) {
            for (const [x, z] of corners(w, d, 35)) {
                kit.box('dark', [40, h - 30, 40], [x, 0, z]);
            }

            return;
        }

        const chest = 420;
        const x = w / 2 - chest / 2 - 20;

        kit.box('main', [chest, h - 30, d - 50], [x, 0, -10]);
        kit.box('main', [30, h - 30, d - 50], [-w / 2 + 35, 0, -10]);

        const front = (h - 90) / drawers;

        for (let i = 0; i < drawers; i++) {
            const y = 50 + i * front;

            kit.box('main', [chest - 12, front - 8, 18], [x, y, d / 2 - 28], {
                round: 4,
            });
            kit.box('metal', [140, 12, 16], [x, y + front - 60, d / 2 - 14]);
        }
    };
}

// Storage

/** A closed cabinet whose doors stand in front of a darker gap. */
function cabinet(kit, { w, d, h }, { bottom = 0, front = 45 } = {}) {
    const deep = d - front;
    const z = -front / 2;

    kit.box('main', [w, h - bottom, deep], [0, bottom, z]);

    return d / 2 - front;
}

function wardrobe(doors) {
    return ({ w, d, h }, kit) => {
        const face = cabinet(kit, { w, d, h });
        const door = w / doors;

        kit.box('dark', [w - 8, h - 90, 4], [0, 70, face + 1]);

        for (const [i, x] of spread(doors, w).entries()) {
            // The first door opens to the left and the others to the right.
            const handle = x + (i === 0 ? 1 : -1) * (door / 2 - 45);

            kit.box('main', [door - 6, h - 86, 20], [x, 78, face + 12], {
                round: 3,
            });
            kit.box('metal', [14, 260, 22], [handle, h * 0.46, face + 33], {
                round: 6,
            });
        }
    };
}

function slidingWardrobe({ w, d, h }, kit) {
    const face = cabinet(kit, { w, d, h }, { front: 80 });
    const door = w / 2 + 20;

    kit.box('main', [w, 40, 80], [0, h - 40, d / 2 - 40]);
    kit.box('main', [w, 60, 80], [0, 0, d / 2 - 40]);
    kit.box('main', [door, h - 104, 24], [-w / 2 + door / 2, 62, face + 16]);
    kit.box(
        'glass',
        [door - 60, h - 164, 6],
        [w / 2 - door / 2, 92, face + 62],
    );

    for (const side of [-1, 1]) {
        kit.box(
            'metal',
            [30, h - 104, 26],
            [w / 2 - door / 2 + side * (door / 2 - 15), 62, face + 52],
        );
        kit.box(
            'metal',
            [door, 30, 26],
            [w / 2 - door / 2, side < 0 ? 62 : h - 72, face + 52],
        );
    }
}

function shelves({ rows, columns = 1, board = 20, plinth = 60 }) {
    return ({ w, d, h }, kit) => {
        const inside = h - plinth;

        kit.box('main', [w, h, 10], [0, 0, -d / 2 + 5]);

        for (const x of [-w / 2 + board / 2, w / 2 - board / 2]) {
            kit.box('main', [board, h, d], [x, 0, 0]);
        }

        if (plinth) {
            kit.box('main', [w - 2 * board, plinth, 18], [0, 0, d / 2 - 29]);
        }

        for (let row = 0; row <= rows; row++) {
            const y = plinth + (row * (inside - board)) / rows;

            kit.box('main', [w - 2 * board, board, d - 10], [0, y, 4]);
        }

        for (let column = 1; column < columns; column++) {
            const x = -w / 2 + board / 2 + (column * (w - board)) / columns;

            kit.box('main', [board, inside, d - 10], [x, plinth, 4]);
        }
    };
}

function lowTvUnit({ w, d, h }, kit) {
    const front = 26;
    const face = cabinet(kit, { w, d, h }, { front });

    kit.box('dark', [w - 8, h - 70, 3], [0, 50, face + 1]);

    for (const x of spread(3, w)) {
        kit.box('main', [w / 3 - 8, h - 74, 20], [x, 52, face + 13], {
            round: 3,
        });
        kit.box('dark', [120, 8, 5], [x, h - 45, face + 23]);
    }
}

function tvUnitOnLegs({ w, d, h }, kit) {
    const bottom = 170;
    const z = d / 2 - 14;

    legs(kit, 'wood', w, d, bottom + 5, { inset: 60, bottom: 13, top: 20 });
    kit.box('main', [w, h - bottom, 12], [0, bottom, -d / 2 + 6]);
    kit.box('main', [w, 22, d], [0, bottom, 0]);
    kit.box('main', [w, 22, d], [0, h - 22, 0]);

    for (const x of [-w / 2 + 11, -w / 6, w / 6, w / 2 - 11]) {
        kit.box('main', [22, h - bottom, d], [x, bottom, 0]);
    }

    // An open part in the middle with a shelf, and a door on each side.
    kit.box('main', [w / 3, 16, d - 20], [0, bottom + 180, 0]);

    for (const side of [-1, 1]) {
        const x = (side * w) / 3;

        kit.box(
            'wood',
            [w / 3 - 34, h - bottom - 50, 18],
            [x, bottom + 25, z - 4],
        );
        kit.box(
            'dark',
            [12, 90, 12],
            [x - side * (w / 6 - 45), bottom + 150, z + 8],
        );
    }
}

// Lamps

/** A hollow shade, open at the top and at the bottom. */
const shade = (bottom, top, h) => [
    [bottom - 4, 0],
    [bottom, 0],
    [top, h],
    [top - 4, h],
    [bottom - 4, 0],
];

function standingLamp({ foot, post, shadeHeight }) {
    return ({ w, h }, kit) => {
        const r = w / 2;
        const from = h - shadeHeight;

        kit.turned(
            'main',
            [
                [0, 0],
                [foot, 0],
                [foot, 14],
                [post, 26],
                [post, from + 60],
                [0, from + 60],
            ],
            [0, 0, 0],
        );
        kit.turned('glow', shade(r, r * 0.72, shadeHeight), [0, from, 0], {
            sides: 48,
        });
        kit.ball('glow', [32, 42, 32], [0, from + 90, 0]);

        for (const [dx, dz] of [
            [1, 0],
            [0, 1],
        ]) {
            const reach = r * 0.83;

            kit.rod(
                'metal',
                3,
                [-dx * reach, from + shadeHeight / 2, -dz * reach],
                [dx * reach, from + shadeHeight / 2, dz * reach],
                6,
            );
        }

        kit.cylinder(
            'metal',
            [5, 5, shadeHeight / 2 - 50],
            [0, from + 55, 0],
            8,
        );
    };
}

/** The outside and the inside of a dome that opens downwards. */
const dome = (r, h) => {
    const curve = (radius, height) =>
        Array.from({ length: 9 }, (_, i) => {
            const turn = (i * Math.PI) / 16;

            return [Math.cos(turn) * radius, Math.sin(turn) * height];
        });

    return [...curve(r, h), ...curve(r - 5, h - 5).reverse()];
};

function arcLamp({ w, d, h }, kit) {
    const r = w / 2;
    const back = -d / 2 + 170;
    const front = d / 2 - r;
    const under = h - 330;

    kit.turned(
        'dark',
        [
            [0, 0],
            [170, 0],
            [170, 36],
            [160, 44],
            [0, 44],
        ],
        [0, 0, back],
    );
    kit.tube('metal', 13, [
        [0, 30, back],
        [0, h * 0.5, back - 40],
        [0, h * 0.86, back + 130],
        [0, h - 13, back + 0.6 * (front - back)],
        [0, h - 60, front - 40],
        [0, under + 165, front],
    ]);
    kit.turned('main', dome(r, 170), [0, under, front]);
    kit.ball('glow', [55, 55, 55], [0, under + 70, front]);
}

function deskLamp({ w, d, h }, kit) {
    const back = -d / 2 + w / 2;
    const joint = [0, h * 0.62, -d / 2 + 30];
    const head = [0, h - 40, d / 2 - 90];

    kit.turned(
        'main',
        [
            [0, 0],
            [w / 2, 0],
            [w / 2, 14],
            [w / 2 - 12, 22],
            [0, 22],
        ],
        [0, 0, back],
    );
    kit.rod('main', 7, [0, 15, back], joint);
    kit.rod('main', 7, joint, head);
    kit.ball('dark', [14, 14, 14], joint);
    kit.ball('dark', [14, 14, 14], head);
    kit.turned('main', dome(72, 95), [0, h - 125, d / 2 - 74], { back: 12 });
    kit.ball('glow', [30, 30, 30], [0, h - 85, d / 2 - 82]);
}

function pendant(kit, { x, r, h, dome: high }) {
    kit.cylinder('dark', [4, 4, h - high - 20], [x, high, 0], 8);
    kit.turned('main', dome(r, high), [x, 0, 0], { sides: 48 });
    kit.ball(
        'glow',
        [r * 0.32, r * 0.32, r * 0.32],
        [x, Math.max(high * 0.4, r * 0.32), 0],
    );
}

function pendantLamp({ w, h }, kit) {
    pendant(kit, { x: 0, r: w / 2, h, dome: 230 });
    kit.cylinder('main', [60, 50, 30], [0, h - 30, 0]);
}

function flatCeilingLamp({ w, h }, kit) {
    const r = w / 2;

    kit.cylinder('main', [r, r, 40], [0, h - 40, 0], 64);
    kit.turned(
        'glow',
        [
            [0, 0],
            [r * 0.6, 8],
            [r * 0.86, 32],
            [r * 0.93, h - 40],
            [0, h - 40],
        ],
        [0, 0, 0],
        { sides: 64 },
    );
}

function barLamp({ w, d, h }, kit) {
    kit.box('main', [w - 120, 30, 60], [0, h - 30, 0], { round: 8 });

    for (const x of [-w / 2 + d / 2, 0, w / 2 - d / 2]) {
        pendant(kit, { x, r: d / 2, h, dome: 150 });
    }
}

// Kitchen and laundry

function handle(kit, [x, y, z], length) {
    kit.rod('metal', 9, [x, y, z], [x, y + length, z]);

    for (const at of [y + 25, y + length - 25]) {
        kit.rod('metal', 6, [x, at, z - 38], [x, at, z], 8);
    }
}

function fridge(doors, { side = false } = {}) {
    return ({ w, d, h }, kit) => {
        const face = d / 2 - 105;
        const bottom = 40;

        kit.box('main', [w, h - bottom, d - 105], [0, bottom, -52.5], {
            round: 4,
        });
        kit.box('dark', [w - 40, bottom, d - 145], [0, 0, -52.5]);

        let y = bottom + 5;

        for (const share of doors) {
            const high = (h - bottom - 5) * share;
            const z = face + 34;

            if (side) {
                for (const sx of [-1, 1]) {
                    const door = w / 2 - 4;

                    kit.box(
                        'main',
                        [door, high - 6, 60],
                        [(sx * w) / 4, y, z],
                        { round: 10 },
                    );
                    handle(kit, [sx * 45, y + high * 0.3, d / 2 - 9], 700);
                }
            } else {
                const long = Math.min(420, high * 0.5);

                kit.box('main', [w, high - 6, 60], [0, y, z], { round: 10 });
                handle(
                    kit,
                    [
                        -w / 2 + 55,
                        y === bottom + 5 && doors.length > 1
                            ? y + high - long - 60
                            : y + 70,
                        d / 2 - 9,
                    ],
                    long,
                );
            }

            y += high;
        }
    };
}

function cooker(rings, ovens) {
    return ({ w, d, h }, kit) => {
        const front = 55;
        const face = d / 2 - front;
        const oven = w / ovens;

        kit.box('main', [w, h - 90, d - front], [0, 80, -front / 2]);
        kit.box('dark', [w - 40, 80, d - front - 60], [0, 0, -front / 2]);
        kit.box('dark', [w, 10, d - 25], [0, h - 10, -12.5], { round: 4 });

        for (const [x, z, r] of rings) {
            kit.cylinder('metal', [r, r, 2], [x * w, h - 1.5, z * d - 12], 40);
            kit.cylinder(
                'dark',
                [r - 8, r - 8, 3],
                [x * w, h - 1.5, z * d - 12],
                40,
            );
        }

        // Controls above the doors.
        kit.box('main', [w, 100, 20], [0, h - 112, face + 10]);

        for (const x of spread(ovens * 2 + 3, w - 80)) {
            kit.rod(
                'dark',
                18,
                [x, h - 62, face + 18],
                [x, h - 62, face + 42],
                20,
            );
        }

        for (const x of spread(ovens, w)) {
            kit.box('main', [oven - 8, h - 280, 22], [x, 160, face + 12], {
                round: 4,
            });
            kit.box('glass', [oven - 120, h - 470, 6], [x, 225, face + 22]);
            kit.rod(
                'metal',
                9,
                [x - oven / 2 + 50, h - 160, d / 2 - 9],
                [x + oven / 2 - 50, h - 160, d / 2 - 9],
            );

            for (const side of [-1, 1]) {
                kit.rod(
                    'metal',
                    6,
                    [x + side * (oven / 2 - 80), h - 160, face + 20],
                    [x + side * (oven / 2 - 80), h - 160, d / 2 - 9],
                    8,
                );
            }
        }

        kit.box('main', [w - 8, 68, 20], [0, 86, face + 10], { round: 4 });
    };
}

function washingMachine({ w, d, h }, kit) {
    const front = 50;
    const face = d / 2 - front;
    const y = 400;
    const ring = (material, radius, from, to) =>
        kit.rod(material, radius, [0, y, face + from], [0, y, face + to], 48);

    kit.box('main', [w, h - 20, d - front], [0, 20, -front / 2], { round: 8 });

    for (const [x, z] of corners(w, d - front, 60)) {
        kit.cylinder('dark', [22, 22, 24], [x, 0, z - front / 2], 16);
    }

    ring('metal', 215, -5, 28);
    ring('dark', 178, 0, 36);
    ring('glass', 150, 0, 48);
    kit.box('metal', [20, 90, 18], [-196, y - 45, face + 38], { round: 6 });
    kit.box('dark', [w - 20, 3, 2], [0, h - 135, face + 0.5]);
    kit.box('main', [170, 90, 8], [-w / 2 + 110, h - 115, face + 3], {
        round: 3,
    });
    kit.box('glass', [150, 50, 6], [w / 2 - 110, h - 95, face + 2]);
    kit.rod('metal', 34, [30, h - 70, face - 2], [30, h - 70, face + 30], 32);
}

// Plants

function pot(kit, r, h) {
    kit.turned(
        'pot',
        [
            [0, 0],
            [r * 0.72, 0],
            [r, h],
            [r - 14, h],
            [r - 20, h - 30],
            [0, h - 30],
        ],
        [0, 0, 0],
    );
    kit.cylinder('soil', [r - 22, r - 20, 6], [0, h - 34, 0]);
}

/** The angle that spreads leaves evenly around a stem. */
const GOLDEN_ANGLE = 137.5;

function tallPlant({ w, h }, kit) {
    pot(kit, 170, 320);

    for (const [i, lean] of [-70, 10, 80].entries()) {
        const top = h * [0.72, 0.84, 0.6][i];
        const foot = [lean * 0.5, 290, (i - 1) * 40];
        const end = [lean * 1.4, top, (i - 1) * 150];

        kit.rod('wood', 11, foot, end, 8);

        for (let j = 0; j < 9; j++) {
            const share = 0.42 + j * 0.0725;
            const at = foot.map((from, k) => from + (end[k] - from) * share);
            const size = w * (0.42 - j * 0.012);

            kit.leaf(
                j % 3 === 0 ? 'leafLight' : 'leaf',
                [size, size * 0.42],
                at,
                j * GOLDEN_ANGLE + i * 50,
                8 + j * 8,
            );
        }
    }
}

function snakePlant({ w, h }, kit) {
    pot(kit, 135, 240);

    for (let i = 0; i < 13; i++) {
        const turn = i * GOLDEN_ANGLE;
        const out = 18 + i * 5.5;
        const radians = (turn * Math.PI) / 180;

        kit.leaf(
            i % 3 === 0 ? 'leafLight' : 'leaf',
            [(h - 210) * (1.02 - i * 0.045), w * 0.17],
            [Math.sin(radians) * out, 205, Math.cos(radians) * out],
            turn,
            88 - i * 1.6,
        );
    }
}

function smallPlant({ w }, kit) {
    pot(kit, 85, 140);

    for (let i = 0; i < 26; i++) {
        const length = w * (0.5 + 0.06 * (i % 3));

        kit.leaf(
            i % 4 === 0 ? 'leafLight' : 'leaf',
            [length, length * 0.36],
            [0, 126 + i * 1.6, 0],
            i * GOLDEN_ANGLE,
            16 + i * 2.85,
        );
    }
}

// Rugs

function rug({ w, d, h }, kit) {
    const strip = 45;
    const inset = 110;

    kit.box('main', [w, h - 1, d], [0, 0, 0]);

    for (const side of [-1, 1]) {
        kit.box(
            'linen',
            [w - 2 * inset, h, strip],
            [0, 0, side * (d / 2 - inset - strip / 2)],
        );
        kit.box(
            'linen',
            [strip, h, d - 2 * inset],
            [side * (w / 2 - inset - strip / 2), 0, 0],
        );
    }
}

function roundRug({ w, h }, kit) {
    const r = w / 2;
    const ring = (outer, inner) => [
        [inner, 0],
        [outer, 0],
        [outer, h],
        [inner, h],
    ];

    kit.cylinder('main', [r, r, h - 1], [0, 0, 0], 72);

    for (const outer of [r - 100, r - 330]) {
        kit.turned('linen', ring(outer, outer - 45), [0, 0, 0], { sides: 72 });
    }
}

const OAK = 0xc29a6b;
const WALNUT = 0x8a5f3f;
const WHITE = 0xeceae5;

/** By model id: the shape, and the colours that differ from the kit. */
export const MODELS = {
    'sofa-two-seat': [sofa(2), { main: 0x7f9183 }],
    'sofa-three-seat': [sofa(3)],
    'sofa-chaise': [
        sofa(3, { chaise: 1 }),
        { main: 0xa59c90, accent: 0x6f8792 },
    ],
    'armchair-club': [sofa(1), { main: 0xb8694f, accent: 0xe7d3b1 }],
    'armchair-wood': [woodenArmchair, { main: 0xd5c8b0, wood: WALNUT }],
    'chair-wood': [woodenChair, { main: OAK }],
    'chair-upholstered': [upholsteredChair, { main: 0x5f7f8c }],
    'chair-office': [officeChair, { main: 0x4c5661 }],
    'bed-single': [bed(1), { main: 0x8fa9b8 }],
    'bed-double': [bed(2), { main: 0x9aa58c }],
    'bed-king': [bed(2), { main: 0xb7a08f, wood: WALNUT }],
    'dining-table-rectangular': [table(), { main: OAK }],
    'dining-table-large': [table({ top: 40, leg: 80 }), { main: WALNUT }],
    'dining-table-round': [roundTable({ foot: 300, post: 45 }), { main: OAK }],
    'coffee-table-rectangular': [
        table({ top: 28, leg: 45, apron: 0, shelf: 120 }),
        { main: OAK },
    ],
    'coffee-table-round': [roundCoffeeTable, { main: WALNUT }],
    'coffee-table-side': [
        roundTable({ foot: 150, post: 16, top: 22 }),
        { main: WHITE },
    ],
    'desk-simple': [desk(0), { main: OAK }],
    'desk-drawers': [desk(3), { main: WHITE }],
    'wardrobe-two-door': [wardrobe(2), { main: WHITE }],
    'wardrobe-three-door': [wardrobe(3), { main: OAK }],
    'wardrobe-sliding': [slidingWardrobe, { main: WHITE, glass: 0xaebcc4 }],
    'shelf-tall': [shelves({ rows: 5 }), { main: OAK }],
    'shelf-low': [shelves({ rows: 2, columns: 2 }), { main: WHITE }],
    'shelf-cube': [
        shelves({ rows: 4, columns: 4, board: 30, plinth: 0 }),
        { main: WHITE },
    ],
    'tv-unit-low': [lowTvUnit, { main: WHITE }],
    'tv-unit-legs': [tvUnitOnLegs, { main: WHITE }],
    'floor-lamp-shade': [
        standingLamp({ foot: 140, post: 12, shadeHeight: 300 }),
        { main: 0x3a3d42 },
    ],
    'floor-lamp-arc': [arcLamp, { main: 0xd8d3c8 }],
    'table-lamp-shade': [
        standingLamp({ foot: 75, post: 26, shadeHeight: 210 }),
        { main: 0x7c9aa3 },
    ],
    'table-lamp-desk': [deskLamp, { main: 0xc65b45 }],
    'ceiling-lamp-pendant': [pendantLamp, { main: 0x3f5a52 }],
    'ceiling-lamp-flat': [flatCeilingLamp, { main: 0xd9d9d6 }],
    'ceiling-lamp-bar': [barLamp, { main: 0x3a3d42 }],
    'fridge-freezer': [fridge([0.36, 0.64]), { main: 0xd5d8da }],
    'fridge-small': [fridge([1]), { main: WHITE }],
    'fridge-side-by-side': [fridge([1], { side: true }), { main: 0xb4b9bd }],
    'oven-cooker': [
        cooker(
            [
                [-0.23, -0.21, 90],
                [0.23, -0.21, 72],
                [-0.23, 0.21, 72],
                [0.23, 0.21, 90],
            ],
            1,
        ),
        { main: WHITE },
    ],
    'oven-range': [
        cooker(
            [
                [-0.32, -0.21, 85],
                [0, 0, 120],
                [0.32, -0.21, 70],
                [-0.32, 0.21, 70],
                [0.32, 0.21, 85],
            ],
            2,
        ),
        { main: 0x3f4a50 },
    ],
    'washing-machine': [washingMachine, { main: WHITE }],
    'washing-machine-slim': [washingMachine, { main: WHITE }],
    'plant-tall': [tallPlant, { pot: 0xd8d3c8 }],
    'plant-snake': [snakePlant, { pot: 0x5b6670 }],
    'plant-small': [smallPlant],
    'rug-rectangular': [rug, { main: 0x6d8596 }],
    'rug-round': [roundRug, { main: 0xb7745a }],
    'rug-runner': [rug, { main: 0x7f8a6a }],
    box: [
        ({ w, d, h }, kit) => kit.box('main', [w, h, d], [0, 0, 0]),
        { main: 0xb9bec4 },
    ],
};
