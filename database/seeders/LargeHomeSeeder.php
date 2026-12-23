<?php

namespace Database\Seeders;

use App\Models\User;
use Database\Factories\HomeFactory;
use Illuminate\Database\Seeder;

/**
 * Adds two synthetic homes for `test@example.com`, to test how fast the editor
 * is: one with 100 walls and 40 doors and windows, and one with 10 rooms and
 * 200 items. It only adds homes.
 */
class LargeHomeSeeder extends Seeder
{
    /**
     * Run the database seeds.
     */
    public function run(): void
    {
        $user = User::query()->where('email', 'test@example.com')->first()
            ?? User::factory()->create(['email' => 'test@example.com', 'name' => 'Test User']);

        $home = HomeFactory::new()->for($user)->large()->create(['name' => 'Large home']);

        $furnished = HomeFactory::new()->for($user)->furnished()->create(['name' => 'Furnished home']);

        $this->command->info('test@example.com: '.route('homes.show', $home, false));
        $this->command->info('test@example.com: '.route('homes.show', $furnished, false));
    }
}
