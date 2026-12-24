/** A Markdown table with aligned columns. */
function table(rows) {
    const widths = rows[0].map((_, i) =>
        Math.max(...rows.map((row) => row[i].length)),
    );
    const line = (cells) =>
        `| ${cells.map((cell, i) => cell.padEnd(widths[i])).join(' | ')} |`;

    return [
        line(rows[0]),
        line(widths.map((width) => '-'.repeat(width))),
        ...rows.slice(1).map(line),
    ].join('\n');
}

/** The text of `docs/library-licences.md`. */
export function licencesPage({ sources, models }, floorMaterials) {
    const yes = (allowed) => (allowed ? 'Yes' : 'No');

    return `# Licences of the library

Every 3D model in the furniture library and every floor texture, with where it comes from. \`npm run library:build\` writes this file from \`resources/library/catalogue.json\` and \`resources/js/editor/model/floorMaterials.json\`, so change those and not this one. \`npm run library:check\` fails when the two differ or when a licence does not allow commercial use and changes.

"Own work" means that the shape was made for this project by the script at the source address, without files, textures or measurements from anyone else. No third party has rights in it, so the project may sell, change and share it.

## Sources

${table([
    [
        'Source',
        'Address',
        'Author',
        'Licence',
        'Commercial use',
        'Changes',
        'Checked on',
    ],
    ...Object.entries(sources).map(([id, source]) => [
        id,
        `<${source.url}>`,
        source.author,
        source.licence,
        yes(source.commercialUse),
        yes(source.changes),
        source.checkedOn,
    ]),
])}

## Models

${table([
    ['Model', 'Id', 'Source', 'Author', 'Licence'],
    ...models.map(({ id, name, source }) => [
        name,
        `\`${id}\``,
        `[${source}](${sources[source].url})`,
        sources[source].author,
        sources[source].licence,
    ]),
])}

## Floor textures

Made smaller with \`resources/library/textures.mjs\` and otherwise as they were downloaded. The plain colour has no texture.

${table([
    ['Id', 'Original', 'Source', 'Author', 'Licence'],
    ...floorMaterials.map(({ id, asset, source }) => [
        `\`${id}\``,
        `[${asset}](https://ambientcg.com/view?id=${asset})`,
        `[${source}](${sources[source].url})`,
        sources[source].author,
        sources[source].licence,
    ]),
])}
`;
}
