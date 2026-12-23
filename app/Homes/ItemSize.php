<?php

namespace App\Homes;

/**
 * Checks the size of an item against the limits of its model. The editor holds
 * sizes within the same limits in `resources/js/editor/model/itemSize.ts`. Both
 * sides are tested with `tests/fixtures/item-sizes.json`.
 */
final class ItemSize
{
    public const array AXES = ['width', 'depth', 'height'];

    /**
     * The axes on which a size is smaller or larger than allowed.
     *
     * @param  array<string, mixed>  $size  whole millimetres by axis, other keys are ignored
     * @param  array<string, array{min: int, max: int}>  $limits  from LibraryModel::sizeLimits()
     * @return list<string>
     */
    public static function outsideLimits(array $size, array $limits): array
    {
        return array_values(array_filter(
            self::AXES,
            fn (string $axis): bool => $size[$axis] < $limits[$axis]['min'] || $size[$axis] > $limits[$axis]['max'],
        ));
    }
}
