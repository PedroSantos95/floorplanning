<?php

namespace App\Models;

use App\Homes\PlanDocument;
use Database\Factories\HomeFactory;
use Illuminate\Contracts\Database\Eloquent\Builder as BuilderContract;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasManyThrough;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Storage;

/**
 * `plan` and `settings` change only through App\Actions\Homes\SaveDocument,
 * which keeps their versions in step.
 *
 * @property int $id
 * @property int $user_id
 * @property string $name
 * @property array<string, mixed> $plan
 * @property int $plan_version
 * @property array<string, mixed> $settings
 * @property int $settings_version
 * @property int|null $open_variant_id
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['name'])]
class Home extends Model
{
    /** @use HasFactory<HomeFactory> */
    use HasFactory;

    /**
     * Settings a home has until its owner changes them. Only changed settings
     * are stored, so a setting added here reaches existing homes too.
     */
    public const array DEFAULT_SETTINGS = [
        'wallThickness' => 100,
        'wallHeight' => 2500,
        'walkwayWidth' => 600,
        'outsideColour' => '#f1efea',
        'ceilingColour' => '#f7f6f3',
    ];

    /**
     * Create a new home with an empty plan.
     *
     * @param  array<string, mixed>  $attributes
     */
    public function __construct(array $attributes = [])
    {
        $this->attributes = [
            'plan' => json_encode(PlanDocument::empty(), JSON_THROW_ON_ERROR),
            'plan_version' => 1,
            'settings' => '{}',
            'settings_version' => 1,
        ];

        parent::__construct($attributes);
    }

    /**
     * The database deletes what belongs to the home. The files are up to us.
     */
    protected static function booted(): void
    {
        static::deleted(function (Home $home): void {
            Storage::disk(PlanImage::DISK)->deleteDirectory(PlanImage::folderOf($home));
        });
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * @return HasMany<Variant, $this>
     */
    public function variants(): HasMany
    {
        return $this->hasMany(Variant::class);
    }

    /**
     * The share links of all variants.
     *
     * @return HasManyThrough<ShareLink, Variant, $this>
     */
    public function shareLinks(): HasManyThrough
    {
        return $this->hasManyThrough(ShareLink::class, Variant::class);
    }

    /**
     * The variant the editor shows first: the one that was open last. A home
     * that has not been switched, or whose last one is gone, opens the oldest.
     */
    public function openVariant(): Variant
    {
        return $this->variants->firstWhere('id', $this->open_variant_id)
            ?? $this->variants->sortBy('id')->firstOrFail();
    }

    /**
     * Looking at another variant does not change the home, so its date stays.
     */
    public function rememberOpenVariant(Variant $variant): void
    {
        self::withoutTimestamps(fn () => $this->forceFill(['open_variant_id' => $variant->id])->save());
    }

    /**
     * @return HasOne<PlanImage, $this>
     */
    public function planImage(): HasOne
    {
        return $this->hasOne(PlanImage::class);
    }

    /**
     * The home's settings, with the defaults for those it has not changed.
     *
     * @return array<string, mixed>
     */
    public function settingsWithDefaults(): array
    {
        return [...self::DEFAULT_SETTINGS, ...$this->settings];
    }

    /**
     * A home in a URL is always one of the signed-in user's own. Any other id
     * answers 404, the same as a home that does not exist.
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
     * A home has one plan image, so the relation has no plural name.
     *
     * @param  string  $childType
     */
    protected function childRouteBindingRelationshipName($childType): string
    {
        return $childType === 'planImage' ? 'planImage' : parent::childRouteBindingRelationshipName($childType);
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'plan' => 'array',
            'plan_version' => 'integer',
            'settings' => 'array',
            'settings_version' => 'integer',
            'open_variant_id' => 'integer',
        ];
    }
}
