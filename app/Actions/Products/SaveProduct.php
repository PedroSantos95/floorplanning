<?php

namespace App\Actions\Products;

use App\Models\AiCall;
use App\Models\Product;
use App\Models\User;
use App\Products\ProductDrafts;
use App\Products\ProductValues;
use App\Products\Reading\SizeText;
use App\Products\SizeQuestion;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * Stores a product with the values the user has confirmed, and notes where each
 * of them came from.
 *
 * @phpstan-import-type Draft from ProductDrafts
 *
 * @phpstan-type Values array{
 *     name: string,
 *     price: int|null,
 *     currency: string|null,
 *     width: int,
 *     depth: int,
 *     height: int,
 *     colour: string|null,
 *     category: string|null,
 * }
 */
class SaveProduct
{
    public function __construct(private readonly ProductDrafts $drafts) {}

    /**
     * Save a new product. An address that is stored already is that product.
     *
     * @param  Values  $values
     */
    public function create(User $user, ?string $url, array $values, ?string $photo, bool $withoutPhoto): Product
    {
        $draft = $url === null ? null : $this->drafts->find($user, $url);
        $known = $url === null ? null : $this->find($user, $url);

        try {
            return $this->save($user, $known ?? $this->blank($user, $url), $draft, $values, $photo, $withoutPhoto);
        } catch (UniqueConstraintViolationException $error) {
            // The same address was saved a moment ago, for example by a second
            // click. This save changes that product.
            $known = $this->find($user, (string) $url) ?? throw $error;

            return $this->save($user, $known, $draft, $values, $photo, $withoutPhoto);
        }
    }

    /**
     * Change a stored product, after its page was read again or by hand.
     *
     * @param  Values  $values
     */
    public function update(User $user, Product $product, bool $isReadAgain, array $values, ?string $photo, bool $withoutPhoto): Product
    {
        $draft = $isReadAgain && $product->url !== null ? $this->drafts->find($user, $product->url) : null;

        return $this->save($user, $product, $draft, $values, $photo, $withoutPhoto);
    }

    /**
     * Change only the price. Everything else stays as it is stored, also when
     * the page was read again and says something else about it.
     */
    public function updatePrice(User $user, Product $product, bool $isReadAgain, ?int $price, ?string $currency): Product
    {
        $draft = $isReadAgain && $product->url !== null ? $this->drafts->find($user, $product->url) : null;
        $value = $price === null ? null : [$price, $currency];
        $isFromPage = $value !== null && $value === ($draft['values']['price'] ?? null);
        $sources = array_diff_key($product->source, ['price' => true]);

        if ($value !== null) {
            $sources['price'] = match (true) {
                $isFromPage => $draft['sources']['price'],
                $value === [$product->price, $product->currency] => $product->source['price'] ?? ProductValues::FROM_USER,
                default => ProductValues::FROM_USER,
            };
        }

        $product->forceFill([
            'price' => $price,
            'currency' => $currency,
            'source' => $sources,
            // The date is that of the price, so another price does not get it.
            'fetched_at' => $isFromPage ? $draft['readAt'] : $product->fetched_at,
        ])->save();

        return $product;
    }

    public function find(User $user, string $url): ?Product
    {
        return $user->products()->where('url_hash', Product::hashOf($url))->first();
    }

    private function blank(User $user, ?string $url): Product
    {
        $product = new Product;
        $product->forceFill([
            'user_id' => $user->id,
            'url' => $url,
            'url_hash' => $url === null ? null : Product::hashOf($url),
            'source' => [],
        ]);

        return $product;
    }

    /**
     * @param  Draft|null  $draft
     * @param  Values  $values
     * @param  string|null  $photo  a WebP file from ProductPhoto that the user uploaded
     */
    private function save(User $user, Product $product, ?array $draft, array $values, ?string $photo, bool $withoutPhoto): Product
    {
        $answer = $draft === null ? null : AiCall::storedAnswer($user, SizeQuestion::about($draft['excerpt']))?->answer;
        $sources = $this->sources($product, $draft, $answer, $values);
        $oldPath = $product->image_path;
        $path = $oldPath;

        if ($photo !== null) {
            $sources['photo'] = ProductValues::FROM_USER;
        } elseif ($withoutPhoto) {
            $path = null;
        } elseif (isset($draft['photo'])) {
            $photo = (string) base64_decode($draft['photo'], true);
            $sources['photo'] = $draft['sources']['photo'];
        } elseif ($path !== null) {
            $sources['photo'] = $product->source['photo'] ?? ProductValues::FROM_USER;
        }

        if ($photo !== null) {
            $path = Product::photoFolder($user->id).'/'.Str::random(40).'.webp';
            Storage::put($path, $photo) ?: throw new RuntimeException('The photo could not be stored.');
        }

        $product->forceFill([
            'name' => $values['name'],
            'price' => $values['price'],
            'currency' => $values['currency'],
            'width_mm' => $values['width'],
            'depth_mm' => $values['depth'],
            'height_mm' => $values['height'],
            'colour' => $values['colour'],
            'category' => $values['category'],
            'ai_category' => $answer['category'] ?? $product->ai_category,
            'image_path' => $path,
            'source' => $sources,
            'fetched_at' => $draft['readAt'] ?? $product->fetched_at,
        ]);

        try {
            DB::transaction(fn () => $product->save());
        } catch (Throwable $error) {
            if ($path !== null && $path !== $oldPath) {
                Storage::delete($path);
            }

            throw $error;
        }

        if ($oldPath !== null && $oldPath !== $path) {
            Storage::delete($oldPath);
        }

        if ($draft !== null) {
            $this->drafts->forget($user, $draft['url']);
        }

        return $product;
    }

    /**
     * A value that equals the one on the page came from there. One that has not
     * changed keeps its source. Any other was typed.
     *
     * @param  Draft|null  $draft
     * @param  array<string, mixed>|null  $answer  what the AI said about this page
     * @param  Values  $values
     * @return array<string, string>
     */
    private function sources(Product $product, ?array $draft, ?array $answer, array $values): array
    {
        $price = $values['price'] === null ? null : [$values['price'], $values['currency']];
        $new = array_diff_key([...$values, 'price' => $price], ['currency' => true]);
        $stored = ! $product->exists ? [] : [
            'name' => $product->name,
            'price' => $product->price === null ? null : [$product->price, $product->currency],
            'width' => $product->width_mm,
            'depth' => $product->depth_mm,
            'height' => $product->height_mm,
            'colour' => $product->colour,
            'category' => $product->category,
        ];
        $sources = [];

        foreach ($new as $name => $value) {
            if ($value === null) {
                continue;
            }

            $sources[$name] = match (true) {
                $value === ($draft['values'][$name] ?? null) => $draft['sources'][$name],
                // The user has only said which of the numbers this is.
                in_array($name, $draft['assign']['axes'] ?? [], true) && in_array($value, $draft['assign']['sizes'], true) => ProductValues::FROM_TEXT,
                in_array($name, SizeText::AXES, true) && $value === ($answer[$name] ?? null) => ProductValues::FROM_AI,
                $value === ($stored[$name] ?? null) => $product->source[$name] ?? ProductValues::FROM_USER,
                default => ProductValues::FROM_USER,
            };
        }

        return $sources;
    }
}
