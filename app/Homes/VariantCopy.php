<?php

namespace App\Homes;

use Illuminate\Support\Str;

/**
 * What a copy of a variant holds. Its items get new ids, and so does everything
 * in the variant that refers to an item.
 */
final class VariantCopy
{
    /**
     * @param  list<array<string, mixed>>  $items
     * @param  list<array<string, mixed>>  $dismissals
     * @return array{items: list<array<string, mixed>>, dismissals: list<array<string, mixed>>}
     */
    public static function of(array $items, array $dismissals): array
    {
        $newIds = [];

        foreach ($items as $item) {
            $newIds[$item['id']] = (string) Str::uuid();
        }

        // One about an item that is gone means nothing in the copy.
        $dismissals = array_filter($dismissals, fn (array $dismissal): bool => array_all(
            $dismissal['places'],
            fn (array $place): bool => isset($newIds[$place['id']]),
        ));

        return [
            'items' => array_map(
                fn (array $item): array => [...$item, 'id' => $newIds[$item['id']]],
                $items,
            ),
            'dismissals' => array_values(array_map(fn (array $dismissal): array => [
                ...$dismissal,
                // An id that is not of an item is of the plan, such as a wall,
                // and the plan is the same for every variant.
                'ids' => array_map(fn (string $id): string => $newIds[$id] ?? $id, $dismissal['ids']),
                'places' => array_map(
                    fn (array $place): array => [...$place, 'id' => $newIds[$place['id']]],
                    $dismissal['places'],
                ),
            ], $dismissals)),
        ];
    }
}
