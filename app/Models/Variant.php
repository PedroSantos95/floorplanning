<?php

namespace App\Models;

use Database\Factories\VariantFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One furniture arrangement of a home. `items`, `dismissals` and `owned`
 * change only through App\Actions\Homes\SaveDocument, which keeps their
 * versions in step.
 *
 * @property int $id
 * @property int $home_id
 * @property string $name
 * @property list<array<string, mixed>> $items
 * @property int $items_version
 * @property list<array<string, mixed>> $dismissals
 * @property int $dismissals_version
 * @property list<int> $owned the products that the user does not have to buy
 * @property int $owned_version
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['name'])]
class Variant extends Model
{
    /** @use HasFactory<VariantFactory> */
    use HasFactory;

    /** @var array<string, mixed> */
    protected $attributes = [
        'items' => '[]',
        'items_version' => 1,
        'dismissals' => '[]',
        'dismissals_version' => 1,
        'owned' => '[]',
        'owned_version' => 1,
    ];

    /**
     * @return BelongsTo<Home, $this>
     */
    public function home(): BelongsTo
    {
        return $this->belongsTo(Home::class);
    }

    /**
     * The variant as the editor receives it, `Variant` in
     * `resources/js/editor/model/items.ts`.
     *
     * @return array<string, mixed>
     */
    public function forEditor(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'items' => $this->items,
            'itemsVersion' => $this->items_version,
            'dismissals' => $this->dismissals,
            'dismissalsVersion' => $this->dismissals_version,
            'owned' => $this->owned,
            'ownedVersion' => $this->owned_version,
        ];
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'items' => 'array',
            'items_version' => 'integer',
            'dismissals' => 'array',
            'dismissals_version' => 'integer',
            'owned' => 'array',
            'owned_version' => 'integer',
        ];
    }
}
