<?php

namespace App\Homes;

use App\Models\LibraryModel;
use App\Models\Product;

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
                '' => ['array:id,libraryModelId,x,y,rotation,width,depth,height,elevation,mount,productId,colour'],
                'id' => ['required', 'string', 'uuid'],
                // Whether it is in the library is checked in problems().
                'libraryModelId' => ['required', 'string', 'max:100'],
                'x' => Limits::millimetres('coordinate'),
                'y' => Limits::millimetres('coordinate'),
                // Degrees, not a length, so a fraction is fine.
                'rotation' => ['required', 'numeric:strict', 'min:0', 'lt:360'],
                // The limits of the model are checked in problems().
                'width' => Limits::millimetres('itemSize'),
                'depth' => Limits::millimetres('itemSize'),
                'height' => Limits::millimetres('itemSize'),
                'elevation' => Limits::millimetres('itemElevation'),
                'mount' => ['required', 'string', 'in:floor,ceiling'],
                // Both are left out of an item without them. Whose product it
                // is, is checked in foreignProducts().
                'productId' => ['integer:strict', 'min:1'],
                'colour' => ['string', 'regex:/\A#[0-9a-f]{6}\z/'],
            ],
        ];
    }

    public static function problems(array $document): array
    {
        $problems = DuplicateIds::problems('items', $document);

        // One query, however many items there are.
        $used = array_values(array_unique(array_column($document, 'libraryModelId')));
        $limits = LibraryModel::query()->whereIn('id', $used)->get()
            ->mapWithKeys(fn (LibraryModel $model): array => [$model->id => $model->sizeLimits()])
            ->all();

        foreach ($document as $index => $item) {
            $allowed = $limits[$item['libraryModelId']] ?? null;

            if ($allowed === null) {
                $problems["items.{$index}.libraryModelId"] = __('homes.invalid_library_model');

                continue;
            }

            foreach (ItemSize::outsideLimits($item, $allowed) as $axis) {
                $problems["items.{$index}.{$axis}"] = __('homes.invalid_item_size', $allowed[$axis]);
            }
        }

        return $problems;
    }

    /**
     * An item can only have a product of the user who owns the home. Every other
     * id gets the same answer, so that it does not tell whether it exists.
     *
     * @param  array<mixed>  $document
     * @return array<string, string> messages by path
     */
    public static function foreignProducts(array $document, int $ownerId): array
    {
        $ids = array_column($document, 'productId');
        $foreign = Product::foreignIds(array_values(array_unique($ids)), $ownerId);
        $problems = [];

        foreach ($document as $index => $item) {
            if (in_array($item['productId'] ?? null, $foreign, true)) {
                $problems["items.{$index}.productId"] = __('homes.invalid_product');
            }
        }

        return $problems;
    }
}
