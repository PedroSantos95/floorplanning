<?php

namespace Database\Seeders;

use App\Models\User;
use Database\Factories\HomeFactory;
use Illuminate\Database\Seeder;
use Illuminate\Support\Str;

/**
 * Adds a synthetic home with a drawn plan for `test@example.com`, and an empty
 * one for a second user, `other@example.com`, to check that access is denied.
 * Both passwords are `password`. Run it as often as needed. It only adds homes.
 */
class SampleHomeSeeder extends Seeder
{
    /**
     * Run the database seeds.
     */
    public function run(): void
    {
        $door = ['type' => 'door', 'width' => 800, 'height' => 2000, 'sill' => 0];
        $window = ['type' => 'window', 'width' => 1200, 'height' => 1200, 'sill' => 900];

        // Two rooms that share a wall: 4.20 m by 3.50 m and 3.00 m by 3.50 m.
        // A door leads in, another one joins the rooms, and each has a window.
        $sample = HomeFactory::new()
            ->for($this->user('test@example.com', 'Test User'))
            ->withPlan([...HomeFactory::plan(
                [[0, 0], [4200, 0], [7200, 0], [7200, 3500], [4200, 3500], [0, 3500]],
                [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [1, 4]],
                [
                    ['wall' => 4, 'offset' => 3300, ...$door, 'hinge' => 'left', 'swing' => 'right'],
                    ['wall' => 6, 'offset' => 2800, ...$door, 'hinge' => 'right', 'swing' => 'left'],
                    ['wall' => 0, 'offset' => 2100, ...$window],
                    ['wall' => 1, 'offset' => 1500, ...$window],
                ],
            ), 'rooms' => [
                ['id' => (string) Str::uuid(), 'x' => 2100, 'y' => 1750, 'name' => 'Living room'],
                ['id' => (string) Str::uuid(), 'x' => 5700, 'y' => 1750, 'name' => 'Kitchen'],
            ]])
            ->create(['name' => 'Sample home']);

        $foreign = HomeFactory::new()
            ->for($this->user('other@example.com', 'Other User'))
            ->create(['name' => 'Home of another user']);

        $this->command->info('test@example.com: '.route('homes.show', $sample, false));
        $this->command->info('other@example.com: '.route('homes.show', $foreign, false));
    }

    private function user(string $email, string $name): User
    {
        return User::query()->where('email', $email)->first()
            ?? User::factory()->create(['email' => $email, 'name' => $name]);
    }
}
