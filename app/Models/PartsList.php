<?php

namespace App\Models;

use App\Products\Parts\CheckedParts;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * The custom model of a product: simple shapes that were checked by
 * App\Products\Parts\CheckedParts. It belongs to the product and so to its
 * user, and every item of the product can show it.
 *
 * @phpstan-import-type Part from CheckedParts
 * @phpstan-import-type Outline from CheckedParts
 * @phpstan-import-type TopShape from CheckedParts
 *
 * @property int $id
 * @property int $product_id
 * @property int $version counts the lists that were built for the product
 * @property list<Part> $parts
 * @property Outline $outline
 * @property list<TopShape> $top
 * @property string $photo the photo it was built from
 */
class PartsList extends Model
{
    /**
     * Store the list of a product in place of the one it had.
     */
    public static function store(Product $product, CheckedParts $checked, string $photo): self
    {
        $list = self::query()->where('product_id', $product->id)->first() ?? new self;
        $isNew = ! $list->exists;
        $list->forceFill([
            'product_id' => $product->id,
            'parts' => $checked->parts,
            'outline' => $checked->outline,
            'top' => $checked->top,
            'photo' => $photo,
        ]);

        if ($isNew) {
            $list->version = 1;
        } elseif ($list->isDirty('parts')) {
            $list->version++;
        }

        $list->save();

        return $list;
    }

    /**
     * @return BelongsTo<Product, $this>
     */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /**
     * What drawing it needs, and nothing that tells whose it is. A visitor with
     * a share link gets this too. The type is `CustomModel` in
     * `resources/js/editor/model/customModel.ts`.
     *
     * @return array{parts: list<Part>, outline: Outline, top: list<TopShape>}
     */
    public function forDrawing(): array
    {
        return ['parts' => $this->parts, 'outline' => $this->outline, 'top' => $this->top];
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'version' => 'integer',
            'parts' => 'array',
            'outline' => 'array',
            'top' => 'array',
        ];
    }
}
