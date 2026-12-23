<?php

namespace App\Actions\Homes;

use App\Models\Home;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class CreateHome
{
    /**
     * Create a home with an empty plan and its first variant.
     */
    public function create(User $user, string $name): Home
    {
        return DB::transaction(function () use ($user, $name): Home {
            $home = $user->homes()->create(['name' => $name]);
            $home->variants()->create(['name' => __('homes.main_variant')]);

            return $home;
        });
    }
}
