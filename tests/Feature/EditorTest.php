<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class EditorTest extends TestCase
{
    use RefreshDatabase;

    public function test_guests_are_redirected_to_the_login_page(): void
    {
        $this->get(route('editor'))->assertRedirect(route('login'));
    }

    public function test_users_without_a_verified_email_cannot_open_the_editor(): void
    {
        $this->actingAs(User::factory()->unverified()->create())
            ->get(route('editor'))
            ->assertRedirect(route('verification.notice'));
    }

    public function test_signed_in_users_can_open_the_editor(): void
    {
        $this->actingAs(User::factory()->create())
            ->get(route('editor'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('editor/Show'));
    }
}
