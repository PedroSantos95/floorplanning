<?php

namespace App\Homes;

use Illuminate\Support\Str;

/**
 * The fit warnings of a variant that the user has dismissed. The TypeScript
 * side is `Dismissal` in `resources/js/editor/model/warnings.ts`.
 *
 * The ids are not looked up. The items are saved apart, so a dismissal can
 * arrive before the item it is about, and stay after that item is gone.
 */
final class DismissalsDocument implements HomeDocument
{
    /** The same list as `WarningKind` in the editor. */
    public const array KINDS = [
        'item_overlaps_wall',
        'items_overlap',
        'item_blocks_door',
        'room_has_no_door',
        'room_cannot_be_entered',
        'floor_cannot_be_reached',
    ];

    /** The lengths of a place, with their limits. */
    private const array LENGTHS = [
        'x' => 'coordinate',
        'y' => 'coordinate',
        'width' => 'itemSize',
        'depth' => 'itemSize',
        'height' => 'itemSize',
        'elevation' => 'itemElevation',
    ];

    public static function key(): string
    {
        return 'dismissals';
    }

    public static function rules(): array
    {
        return [
            'dismissals' => ['present', 'list', 'max:'.Limits::count('dismissals')],
        ];
    }

    public static function entryRules(): array
    {
        $most = Limits::count('dismissalIds');

        // What is in the two lists is checked in problems(), once they are
        // known to be short.
        return [
            'dismissals' => [
                '' => ['array:kind,ids,places,state'],
                'kind' => ['required', 'string', 'in:'.implode(',', self::KINDS)],
                'ids' => ['required', 'list', "max:{$most}"],
                'places' => ['present', 'list', "max:{$most}"],
                // A short code made in the browser, for a kind that has one.
                'state' => ['sometimes', 'string', 'regex:/^[0-9a-z]{1,16}$/D'],
            ],
        ];
    }

    public static function problems(array $document): array
    {
        $problems = [];

        foreach ($document as $index => $dismissal) {
            foreach ($dismissal['ids'] as $at => $id) {
                if (! Str::isUuid($id)) {
                    $problems["dismissals.{$index}.ids.{$at}"] = __('homes.invalid_dismissal');
                }
            }

            foreach ($dismissal['places'] as $at => $place) {
                if (! self::isPlace($place, $dismissal['ids'])) {
                    $problems["dismissals.{$index}.places.{$at}"] = __('homes.invalid_dismissal');
                }
            }
        }

        return $problems;
    }

    /**
     * Whether it is the space of one of the items the warning is about.
     *
     * @param  list<mixed>  $ids
     */
    private static function isPlace(mixed $place, array $ids): bool
    {
        if (! is_array($place)
            || count($place) !== count(self::LENGTHS) + 2
            || ! in_array($place['id'] ?? null, $ids, true)) {
            return false;
        }

        $rotation = $place['rotation'] ?? null;

        if ((! is_int($rotation) && ! is_float($rotation)) || $rotation < 0 || $rotation >= 360) {
            return false;
        }

        foreach (self::LENGTHS as $field => $limit) {
            $length = $place[$field] ?? null;
            [$min, $max] = Limits::range($limit);

            if (! is_int($length) || $length < $min || $length > $max) {
                return false;
            }
        }

        return true;
    }
}
