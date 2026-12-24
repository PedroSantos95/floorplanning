<?php

namespace App\Actions\Homes;

use App\Homes\Limits;
use App\Homes\VariantCopy;
use App\Homes\VariantRefused;
use App\Models\Home;
use App\Models\Variant;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Adds and deletes the variants of a home, which has at least one and at most
 * `variants` of `limits.json`. A new variant is the one that is open.
 */
class ManageVariants
{
    /** The longest name, as in HomeNameRequest. */
    private const int NAME_LENGTH = 100;

    /**
     * @throws VariantRefused when the home has the most it can have
     */
    public function addEmpty(Home $home): Variant
    {
        return $this->add($home, fn (array $names): array => [
            'name' => $this->freeName($names, count($names) + 1, fn (int $number): string => __('variants.new_name', ['number' => $number])),
        ]);
    }

    /**
     * Copy a variant as it is stored, with new ids for its items.
     *
     * @throws VariantRefused when the home has the most it can have
     */
    public function duplicate(Home $home, Variant $variant): Variant
    {
        return $this->add($home, function (array $names) use ($variant): array {
            // Read again, now that nothing else can write.
            $source = $variant->fresh() ?? abort(404);

            return [
                'name' => $this->freeName($names, 1, fn (int $number): string => $this->copyName($source->name, $number)),
                ...VariantCopy::of($source->items, $source->dismissals),
                // What the user owns, they own in every arrangement.
                'owned' => $source->owned,
            ];
        });
    }

    /**
     * @throws VariantRefused when it is the last one
     */
    public function delete(Home $home, Variant $variant): void
    {
        DB::transaction(function () use ($home, $variant): void {
            $this->lock($home);

            if ($home->variants()->whereKeyNot($variant->getKey())->doesntExist()) {
                throw new VariantRefused(__('variants.last'));
            }

            $variant->delete();
        });
    }

    /**
     * @param  callable(list<string>): array<string, mixed>  $attributes  gets the names that are taken
     */
    private function add(Home $home, callable $attributes): Variant
    {
        return DB::transaction(function () use ($home, $attributes): Variant {
            $this->lock($home);

            $names = array_values($home->variants()->pluck('name')->all());
            $most = Limits::count('variants');

            if (count($names) >= $most) {
                throw new VariantRefused(__('variants.too_many', ['count' => $most]));
            }

            $variant = $home->variants()->make();
            $variant->forceFill($attributes($names))->save();
            $home->rememberOpenVariant($variant);

            return $variant;
        });
    }

    /**
     * Let one request at a time count the variants of a home. An UPDATE holds
     * the row until the transaction ends, and in SQLite, which has no other
     * lock for this, the whole database.
     */
    private function lock(Home $home): void
    {
        $updated = $home->newQuery()->whereKey($home->getKey())->update(['updated_at' => now()]);

        abort_if($updated === 0, 404);
    }

    /**
     * @param  list<string>  $taken
     * @param  callable(int): string  $name
     */
    private function freeName(array $taken, int $from, callable $name): string
    {
        while (in_array($name($from), $taken, true)) {
            $from++;
        }

        return $name($from);
    }

    private function copyName(string $name, int $number): string
    {
        $copy = fn (string $name): string => $number === 1
            ? __('variants.copy_name', ['name' => $name])
            : __('variants.copy_name_numbered', ['name' => $name, 'number' => $number]);

        return $copy(trim(Str::substr($name, 0, self::NAME_LENGTH - Str::length($copy('')))));
    }
}
