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
                '' => ['array:id,libraryModelId,x,y,rotation,width,depth,height,elevation,mount,productId,modelSource,colour,lightOn,lightStrength,lightColour'],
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
                // These are left out of an item without them. Whose product it
                // is, is checked in foreignProducts().
                'productId' => ['integer:strict', 'min:1'],
                // The item shows the custom model of its product, and not the
                // model of the library. See missingCustomModels().
                'modelSource' => ['string', 'in:custom'],
                'colour' => ['string', 'regex:/\A#[0-9a-f]{6}\z/'],
                // Left out of a lamp until the user changes them. Another item
                // may have them too, when it got the model of a lamp and lost
                // it again.
                'lightOn' => ['sometimes', 'required', 'boolean:strict'],
                'lightStrength' => ['sometimes', 'required', 'integer:strict', Limits::between('lightStrength')],
                'lightColour' => ['sometimes', 'required', 'string', 'in:warm,neutral,cool'],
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

    /**
     * An item can only show a custom model that its own product has. A product
     * that was deleted took its custom model along. Its items may still name it,
     * like the product itself, and show the model of the library.
     *
     * @param  array<mixed>  $document
     * @return array<string, string> messages by path
     */
    public static function missingCustomModels(array $document, int $ownerId): array
    {
        $custom = array_filter($document, fn (array $item): bool => isset($item['modelSource']));
        $ids = array_values(array_unique(array_column($custom, 'productId')));
        $without = $ids === [] ? [] : Product::query()
            ->where('user_id', $ownerId)
            ->whereIn('id', $ids)
            ->whereDoesntHave('partsList')
            ->pluck('id')
            ->all();
        $problems = [];

        foreach ($custom as $index => $item) {
            if (! isset($item['productId']) || in_array($item['productId'], $without, true)) {
                $problems["items.{$index}.modelSource"] = __('homes.invalid_custom_model');
            }
        }

        return $problems;
    }
}
