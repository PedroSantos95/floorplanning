<?php

namespace App\Models;

use Database\Factories\UserFactory;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Laravel\Fortify\Contracts\PasskeyUser;
use Laravel\Fortify\PasskeyAuthenticatable;
use Laravel\Fortify\TwoFactorAuthenticatable;

/**
 * @property int $id
 * @property string $name
 * @property string $email
 * @property Carbon|null $email_verified_at
 * @property string $password
 * @property string|null $two_factor_secret
 * @property string|null $two_factor_recovery_codes
 * @property Carbon|null $two_factor_confirmed_at
 * @property string|null $remember_token
 * @property int|null $height_mm
 * @property int|null $standing_eye_height_mm
 * @property int|null $seated_eye_height_mm
 * @property int|null $child_eye_height_mm
 * @property int|null $wheelchair_eye_height_mm
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['name', 'email', 'password'])]
#[Hidden([
    'password', 'two_factor_secret', 'two_factor_recovery_codes', 'remember_token',
    // Pages that need these get them from walkSettings().
    'height_mm', 'standing_eye_height_mm', 'seated_eye_height_mm', 'child_eye_height_mm', 'wheelchair_eye_height_mm',
])]
class User extends Authenticatable implements MustVerifyEmail, PasskeyUser
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable, PasskeyAuthenticatable, TwoFactorAuthenticatable;

    /** What applies until the user says otherwise, in millimetres. */
    private const array DEFAULT_WALK_SETTINGS = [
        'height' => 1700,
        'seated' => 1200,
        'child' => 1000,
        'wheelchair' => 1150,
    ];

    /**
     * The database deletes what belongs to a deleted user, but not the files.
     * The homes go one by one, so that each takes its own files with it.
     */
    protected static function booted(): void
    {
        static::deleting(function (User $user): void {
            $user->homes()->get(['id'])->each(fn (Home $home) => $home->delete());
        });
        static::deleted(fn (User $user) => Storage::deleteDirectory(Product::photoFolder($user->id)));
    }

    /**
     * How tall the user is and from which height each preset of walk mode looks,
     * in millimetres. A standing eye height of null follows from the height.
     *
     * @return array{height: int, eyeHeights: array{standing: int|null, seated: int, child: int, wheelchair: int}}
     */
    public function walkSettings(): array
    {
        return [
            'height' => $this->height_mm ?? self::DEFAULT_WALK_SETTINGS['height'],
            'eyeHeights' => [
                'standing' => $this->standing_eye_height_mm,
                'seated' => $this->seated_eye_height_mm ?? self::DEFAULT_WALK_SETTINGS['seated'],
                'child' => $this->child_eye_height_mm ?? self::DEFAULT_WALK_SETTINGS['child'],
                'wheelchair' => $this->wheelchair_eye_height_mm ?? self::DEFAULT_WALK_SETTINGS['wheelchair'],
            ],
        ];
    }

    /**
     * @param  array{standing: int|null, seated: int, child: int, wheelchair: int}  $eyeHeights
     */
    public function saveWalkSettings(int $height, array $eyeHeights): void
    {
        $this->forceFill([
            'height_mm' => $height,
            'standing_eye_height_mm' => $eyeHeights['standing'],
            'seated_eye_height_mm' => $eyeHeights['seated'],
            'child_eye_height_mm' => $eyeHeights['child'],
            'wheelchair_eye_height_mm' => $eyeHeights['wheelchair'],
        ])->save();
    }

    /**
     * @return HasMany<Home, $this>
     */
    public function homes(): HasMany
    {
        return $this->hasMany(Home::class);
    }

    /**
     * @return HasMany<Product, $this>
     */
    public function products(): HasMany
    {
        return $this->hasMany(Product::class);
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'two_factor_confirmed_at' => 'datetime',
            'height_mm' => 'integer',
            'standing_eye_height_mm' => 'integer',
            'seated_eye_height_mm' => 'integer',
            'child_eye_height_mm' => 'integer',
            'wheelchair_eye_height_mm' => 'integer',
        ];
    }
}
