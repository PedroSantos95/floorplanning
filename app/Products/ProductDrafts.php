<?php

namespace App\Products;

use App\Models\User;
use Illuminate\Support\Facades\Cache;

/**
 * What was read from a page and is not saved yet, kept for a day by user and
 * address. The page is not fetched again for the same address, and the server
 * knows where a value came from without asking the browser.
 *
 * @phpstan-type Draft array{
 *     url: string,
 *     values: array<string, mixed>,
 *     sources: array<string, string>,
 *     assign: array{axes: list<string>, sizes: list<int>}|null,
 *     notes: list<string>,
 *     photo: string|null,
 *     excerpt: string,
 *     readAt: string,
 * }
 */
class ProductDrafts
{
    /** @return Draft|null */
    public function find(User $user, string $url): ?array
    {
        return Cache::get($this->key($user, $url));
    }

    /** @param  Draft  $draft  the photo is a WebP file in base64 */
    public function put(User $user, array $draft): void
    {
        Cache::put($this->key($user, $draft['url']), $draft, now()->addDay());
    }

    public function forget(User $user, string $url): void
    {
        Cache::forget($this->key($user, $url));
    }

    private function key(User $user, string $url): string
    {
        return "product-draft:{$user->id}:".hash('sha256', $url);
    }
}
