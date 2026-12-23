<?php

namespace App\Homes;

use App\Models\LibraryModel;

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
                '' => ['array:id,libraryModelId,x,y,rotation,width,depth,height,elevation,mount'],
                'id' => ['required', 'string', 'uuid'],
                // Whether it is in the library is checked in problems().
                'libraryModelId' => ['required', 'string', 'max:100'],
                'x' => Limits::millimetres('coordinate'),
                'y' => Limits::millimetres('coordinate'),
                // Degrees, not a length, so a fraction is fine.
                'rotation' => ['required', 'numeric:strict', 'min:0', 'lt:360'],
                'width' => Limits::millimetres('itemSize'),
                'depth' => Limits::millimetres('itemSize'),
                'height' => Limits::millimetres('itemSize'),
                'elevation' => Limits::millimetres('itemElevation'),
                'mount' => ['required', 'string', 'in:floor,ceiling'],
            ],
        ];
    }

    public static function problems(array $document): array
    {
        $problems = DuplicateIds::problems('items', $document);

        // One query, however many items there are.
        $used = array_values(array_unique(array_column($document, 'libraryModelId')));
        $known = array_flip(LibraryModel::query()->whereIn('id', $used)->pluck('id')->all());

        foreach ($document as $index => $item) {
            if (! isset($known[$item['libraryModelId']])) {
                $problems["items.{$index}.libraryModelId"] = __('homes.invalid_library_model');
            }
        }

        return $problems;
    }
}
