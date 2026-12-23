<?php

namespace App\Homes;

/**
 * Finds entries that repeat an id used earlier in the same list. Laravel's
 * `distinct` rule compares every pair, which is slow on a full plan.
 */
final class DuplicateIds
{
    /**
     * @param  array<int, array{id: string}>  $entries
     * @return array<string, string>
     */
    public static function problems(string $path, array $entries): array
    {
        $problems = [];
        $seen = [];

        foreach ($entries as $index => $entry) {
            if (isset($seen[$entry['id']])) {
                $problems["{$path}.{$index}.id"] = __('homes.invalid_duplicate');
            }

            $seen[$entry['id']] = true;
        }

        return $problems;
    }
}
