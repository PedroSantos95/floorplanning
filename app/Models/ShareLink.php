<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;
use SensitiveParameter;

/**
 * A read-only link to one variant. Whoever has the token in its address can look
 * at the variant, so the token is given out once and only its hash is stored.
 * The database deletes the links of a variant or a home that is deleted.
 *
 * @property int $id
 * @property int $variant_id
 * @property string $token_hash
 * @property Carbon|null $revoked_at
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Hidden(['token_hash'])]
class ShareLink extends Model
{
    private const int TOKEN_BYTES = 32;

    /**
     * Create a link and the token for its address. The token cannot be read
     * again later.
     *
     * @return array{self, string}
     */
    public static function createFor(Variant $variant): array
    {
        $token = bin2hex(random_bytes(self::TOKEN_BYTES));

        $link = new self;
        $link->variant()->associate($variant);
        $link->token_hash = self::hash($token);
        $link->save();

        return [$link, $token];
    }

    /**
     * The link with this token, unless it was switched off.
     */
    public static function findWorking(#[SensitiveParameter] string $token): ?self
    {
        return self::query()
            ->where('token_hash', self::hash($token))
            ->whereNull('revoked_at')
            ->with('variant.home')
            ->first();
    }

    /**
     * Switch the link off for good. The date of the first time stays.
     */
    public function revoke(): void
    {
        $this->newQuery()->whereKey($this->getKey())->whereNull('revoked_at')->update(['revoked_at' => now()]);
    }

    /**
     * @return BelongsTo<Variant, $this>
     */
    public function variant(): BelongsTo
    {
        return $this->belongsTo(Variant::class);
    }

    /**
     * The link in the list of its owner, `ShareLink` in
     * `resources/js/editor/store/sendShareLinks.ts`.
     *
     * @return array<string, mixed>
     */
    public function forOwner(): array
    {
        return [
            'id' => $this->id,
            'variantName' => $this->variant->name,
            'createdAt' => $this->created_at?->toIso8601String(),
            'isSwitchedOff' => $this->revoked_at !== null,
        ];
    }

    /**
     * A token is random and long, so a fast hash without a salt is enough and
     * can be looked up.
     */
    private static function hash(#[SensitiveParameter] string $token): string
    {
        return hash('sha256', $token);
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['revoked_at' => 'datetime'];
    }
}
