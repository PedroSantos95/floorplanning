<?php

namespace App\Homes;

/**
 * The items of a variant. The TypeScript side is
 * `resources/js/editor/model/items.ts`.
 */
final class ItemsDocument implements HomeDocument
{
    public static function key(): string
    {
        return 'items';
    }

    public static function rules(): array
    {
        return [
            'items' => ['present', 'list', 'max:'.Limits::count('items')],
        ];
    }

    public static function entryRules(): array
    {
        return [
            'items' => [
                '' => ['array:id,x,y,rotation,width,depth,height,elevation'],
                'id' => ['required', 'string', 'uuid'],
                'x' => Limits::millimetres('coordinate'),
                'y' => Limits::millimetres('coordinate'),
                // Degrees, not a length, so a fraction is fine.
                'rotation' => ['required', 'numeric:strict', 'min:0', 'lt:360'],
                'width' => Limits::millimetres('itemSize'),
                'depth' => Limits::millimetres('itemSize'),
                'height' => Limits::millimetres('itemSize'),
                'elevation' => Limits::millimetres('itemElevation'),
            ],
        ];
    }

    public static function problems(array $document): array
    {
        return DuplicateIds::problems('items', $document);
    }
}
