<?php

namespace App\Actions\Products;

use App\Models\User;
use App\Products\Fetch\FetchFailed;
use App\Products\Fetch\SafeFetcher;
use App\Products\Fetch\WebAddress;
use App\Products\ProductDrafts;
use App\Products\ProductPhoto;
use App\Products\ReadFailure;
use App\Products\Reading\PageReader;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Fetches the page of a product, reads it and keeps what was found as a draft
 * until the user saves it. It uses no AI.
 *
 * @phpstan-import-type Draft from ProductDrafts
 */
class ReadProductPage
{
    /** The page names a photo that could not be copied. */
    public const string PHOTO_FAILED = 'photo_failed';

    private const int PAGES_PER_MINUTE = 10;

    private const int PAGES_PER_DAY = 200;

    public function __construct(
        private readonly SafeFetcher $fetcher,
        private readonly PageReader $reader,
        private readonly ProductDrafts $drafts,
    ) {}

    /**
     * @return Draft
     *
     * @throws FetchFailed
     */
    public function read(User $user, WebAddress $address): array
    {
        $this->countFetch($user);

        $page = $this->fetcher->page($address);
        $reading = $this->reader->read($page->body, $page->url, $page->charset)
            ?? throw new FetchFailed(ReadFailure::NothingFound);

        $values = $reading->values;
        $sources = $reading->sources;
        $notes = $reading->notes;
        $photo = null;

        if (isset($values['photo'])) {
            $photo = $this->photo(WebAddress::parse($page->url), $values['photo']);
            unset($values['photo']);

            if ($photo === null) {
                unset($sources['photo']);
                $notes[] = self::PHOTO_FAILED;
            }
        }

        $draft = [
            'url' => $address->url(),
            'values' => $values,
            'sources' => $sources,
            'assign' => $reading->assign,
            'notes' => $notes,
            'photo' => $photo === null ? null : base64_encode($photo),
            'excerpt' => $reading->excerpt,
            'readAt' => now()->toIso8601String(),
        ];

        $this->drafts->put($user, $draft);

        return $draft;
    }

    /** A product without its photo is still worth reading. */
    private function photo(WebAddress $page, string $link): ?string
    {
        try {
            return ProductPhoto::copy($this->fetcher->photo($page->follow($link)));
        } catch (FetchFailed) {
            return null;
        }
    }

    /**
     * @throws FetchFailed
     */
    private function countFetch(User $user): void
    {
        $limits = [
            ["product-fetch-minute:{$user->id}", self::PAGES_PER_MINUTE, 60],
            ["product-fetch-day:{$user->id}", self::PAGES_PER_DAY, 86400],
        ];

        foreach ($limits as [$key, $most]) {
            if (RateLimiter::tooManyAttempts($key, $most)) {
                throw new FetchFailed(ReadFailure::TooMany);
            }
        }

        foreach ($limits as [$key, , $seconds]) {
            RateLimiter::hit($key, $seconds);
        }
    }
}
