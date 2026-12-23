/** A name cut to a number of letters, with an ellipsis when some are gone. */
export function shorten(name: string, letters: number): string {
    const all = Array.from(name);

    return all.length <= letters
        ? name
        : `${all
              .slice(0, letters - 1)
              .join('')
              .trimEnd()}…`;
}
