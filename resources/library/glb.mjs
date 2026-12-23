import { Color } from 'three';

const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
const VERTICES = 34962;
const INDICES = 34963;

/**
 * Write the parts of a model as a binary glTF file, in metres.
 *
 * @returns {Buffer}
 */
export function toGlb(name, parts) {
    const chunks = [];
    const bufferViews = [];
    const accessors = [];
    let length = 0;

    function addView(array, target, accessor) {
        const bytes = Buffer.from(
            array.buffer,
            array.byteOffset,
            array.byteLength,
        );
        const padding = Buffer.alloc((4 - (bytes.length % 4)) % 4);

        bufferViews.push({
            buffer: 0,
            byteOffset: length,
            byteLength: bytes.length,
            target,
        });
        chunks.push(bytes, padding);
        length += bytes.length + padding.length;
        accessors.push({ bufferView: bufferViews.length - 1, ...accessor });

        return accessors.length - 1;
    }

    const primitives = parts.map(({ geometry }, material) => {
        const positions = geometry.attributes.position.array.map(
            (millimetres) => millimetres / 1000,
        );
        const count = positions.length / 3;
        const axis = (i) => positions.filter((_, at) => at % 3 === i);
        const extreme = (pick) =>
            [0, 1, 2].map((i) => axis(i).reduce((a, b) => pick(a, b)));

        if (count > 65535) {
            throw new Error(`${name} has too many points in one material.`);
        }

        return {
            attributes: {
                POSITION: addView(positions, VERTICES, {
                    componentType: FLOAT,
                    count,
                    type: 'VEC3',
                    min: extreme(Math.min),
                    max: extreme(Math.max),
                }),
                NORMAL: addView(geometry.attributes.normal.array, VERTICES, {
                    componentType: FLOAT,
                    count,
                    type: 'VEC3',
                }),
            },
            indices: addView(new Uint16Array(geometry.index.array), INDICES, {
                componentType: UNSIGNED_SHORT,
                count: geometry.index.count,
                type: 'SCALAR',
            }),
            material,
        };
    });

    const json = Buffer.from(
        JSON.stringify({
            asset: { version: '2.0', generator: 'resources/library' },
            scene: 0,
            scenes: [{ nodes: [0] }],
            nodes: [{ name, mesh: 0 }],
            meshes: [{ name, primitives }],
            materials: parts.map(
                ({ name: part, colour, roughness, metalness = 0 }) => ({
                    name: part,
                    pbrMetallicRoughness: {
                        baseColorFactor: [...new Color(colour).toArray(), 1],
                        metallicFactor: metalness,
                        roughnessFactor: roughness,
                    },
                }),
            ),
            accessors,
            bufferViews,
            buffers: [{ byteLength: length }],
        }),
    );

    const text = Buffer.concat([
        json,
        Buffer.alloc((4 - (json.length % 4)) % 4, ' '),
    ]);
    const header = Buffer.alloc(20);
    const binaryHeader = Buffer.alloc(8);

    header.write('glTF', 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(20 + text.length + 8 + length, 8);
    header.writeUInt32LE(text.length, 12);
    header.write('JSON', 16);
    binaryHeader.writeUInt32LE(length, 0);
    binaryHeader.write('BIN\0', 4);

    return Buffer.concat([header, text, binaryHeader, ...chunks]);
}
