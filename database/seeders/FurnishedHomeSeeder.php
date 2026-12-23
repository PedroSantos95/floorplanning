<?php

namespace Database\Seeders;

use App\Models\User;
use Database\Factories\HomeFactory;
use Illuminate\Database\Seeder;

/**
 * Adds a synthetic home with 60 items in six rooms for `test@example.com`, to
 * test how fast the 3D view is. It brings the furniture library up to date and
 * otherwise only adds a home.
 */
class FurnishedHomeSeeder extends Seeder
{
    /**
     * Run the database seeds.
     */
    public function run(): void
    {
        $this->call(LibrarySeeder::class);

        $user = User::query()->where('email', 'test@example.com')->first()
            ?? User::factory()->create(['email' => 'test@example.com', 'name' => 'Test User']);

        $home = HomeFactory::new()->for($user)->furnishedRooms()->create(['name' => 'Home with 60 items']);

        $this->command->info('test@example.com: '.route('homes.show', $home, false));
    }
}
