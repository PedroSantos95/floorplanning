<?php

namespace Database\Seeders;

use App\Models\User;
use Database\Factories\HomeFactory;
use Illuminate\Database\Seeder;

/**
 * Adds a synthetic home with 100 walls and 40 doors and windows for
 * `test@example.com`, to test how fast the editor is. It only adds a home.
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

        $this->command->info('test@example.com: '.route('homes.show', $home, false));
    }
}
