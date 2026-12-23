<?php

namespace App\Models;

use Database\Factories\ProductFactory;
use Illuminate\Contracts\Database\Eloquent\Builder as BuilderContract;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Storage;

/**
 * A real product from a shop. It changes only through
 * App\Actions\Products\SaveProduct, which keeps `source` in step.
 *
 * @property int $id
 * @property int $user_id
 * @property string|null $url
 * @property string|null $url_hash
 * @property string $name
 * @property int|null $price in whole minor units, such as cents
 * @property string|null $currency
 * @property int $width_mm
 * @property int $depth_mm
 * @property int $height_mm
 * @property string|null $colour
 * @property string|null $category in the words of the shop
 * @property string|null $ai_category
 * @property string|null $image_path
 * @property array<string, string> $source where each value came from, by the names in App\Products\ProductValues
 * @property Carbon|null $fetched_at when the page was read
 */
class Product extends Model
{
    /** @use HasFactory<ProductFactory> */
    use HasFactory;

    protected static function booted(): void
    {
        static::deleted(fn (Product $product) => $product->image_path === null ?: Storage::delete($product->image_path));
    }

    /** The folder with the photos of a user. */
    public static function photoFolder(int $userId): string
    {
        return "products/{$userId}";
    }

    public static function hashOf(string $url): string
    {
        return hash('sha256', $url);
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * What the editor gets. The type is in `resources/js/editor/model/product.ts`.
     *
     * @return array<string, mixed>
     */
    public function forEditor(): array
    {
        return [
            'id' => $this->id,
            'url' => $this->url,
            'name' => $this->name,
            'price' => $this->price,
            'currency' => $this->currency,
            'width' => $this->width_mm,
            'depth' => $this->depth_mm,
            'height' => $this->height_mm,
            'colour' => $this->colour,
            'category' => $this->category,
            'sources' => (object) $this->source,
            // A new photo has a new address, so the browser can keep this one.
            'photoUrl' => $this->image_path === null
                ? null
                : route('products.photo', ['product' => $this, 'v' => pathinfo($this->image_path, PATHINFO_FILENAME)], false),
            'readAt' => $this->fetched_at?->toIso8601String(),
        ];
    }

    /**
     * A product in a URL is always one of the signed-in user's own. Any other
     * id answers 404, the same as a product that does not exist.
     *
     * @param  Model|BuilderContract  $query
     * @param  mixed  $value
     * @param  string|null  $field
     */
    public function resolveRouteBindingQuery($query, $value, $field = null): BuilderContract
    {
        return parent::resolveRouteBindingQuery($query, $value, $field)->where('user_id', Auth::id());
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'price' => 'integer',
            'width_mm' => 'integer',
            'depth_mm' => 'integer',
            'height_mm' => 'integer',
            'source' => 'array',
            'fetched_at' => 'datetime',
        ];
    }
}
