/** Whether a key belongs to a field, menu or dialog and not to the editor. */
export function isForeignKey(event: KeyboardEvent): boolean {
    const target = event.target;

    if (!(target instanceof Element)) {
        return false;
    }

    if (
        target.closest(
            'input, textarea, select, [contenteditable], [role=dialog], [role=menu], [role=listbox]',
        )
    ) {
        return true;
    }

    // These two press the button or follow the link that has the focus.
    return (
        [' ', 'Enter'].includes(event.key) &&
        target.closest('button, a') !== null
    );
}
