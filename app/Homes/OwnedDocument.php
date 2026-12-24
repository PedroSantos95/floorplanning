<?php

namespace App\Homes;

use App\Models\Product;

/**
 * The ids of the products that the user already owns and does not have to buy
 * for a variant. The TypeScript side is `owned` of `Variant` in
 * `resources/js/editor/model/items.ts`.
 *
 * An id can stay when its last item is gone, so that undo finds it as it was.
 */
final class OwnedDocument implements HomeDocument
{
    public static function key(): string
    {
        return 'owned';
    }

    public static function rules(): array
    {
        return [
            'owned' => ['present', 'list', 'max:'.Limits::count('owned')],
        ];
    }

    public static function entryRules(): array
    {
        // Whose product it is, is checked in foreignProducts().
        return [
            'owned' => ['' => ['required', 'integer:strict', 'min:1']],
        ];
    }

    public static function problems(array $document): array
    {
        $repeated = array_diff_key($document, array_unique($document));

        return array_combine(
            array_map(fn (int|string $index): string => "owned.{$index}", array_keys($repeated)),
            array_fill(0, count($repeated), __('homes.invalid_duplicate')),
        );
    }

    /**
     * Only a product of the owner of the home, also one that was deleted. Every
     * other id gets the same answer, whether it exists or not.
     *
     * @param  array<mixed>  $document
     * @return array<string, string> messages by path
     */
    public static function foreignProducts(array $document, int $ownerId): array
    {
        $foreign = Product::foreignIds(array_values($document), $ownerId);
        $problems = [];

        foreach ($document as $index => $id) {
            if (in_array($id, $foreign, true)) {
                $problems["owned.{$index}"] = __('homes.invalid_owned');
            }
        }

        return $problems;
    }
}
