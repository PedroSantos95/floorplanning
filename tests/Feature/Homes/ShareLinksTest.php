<?php

namespace Tests\Feature\Homes;

use App\Models\Home;
use App\Models\ShareLink;
use App\Models\User;
use App\Models\Variant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** What the owner of a home does with its share links. */
class ShareLinksTest extends TestCase
{
    use RefreshDatabase;

    private Home $home;

    private Variant $variant;

    protected function setUp(): void
    {
        parent::setUp();

        $this->home = Home::factory()->for(User::factory())->withRoom()->create();
        $this->variant = $this->home->variants()->sole();
        $this->actingAs($this->home->user);
    }

    public function test_the_address_of_a_new_link_is_shown_once_and_only_its_hash_is_stored(): void
    {
        $this->freezeSecond();

        $answer = $this->postJson(route('homes.share-links.store', [$this->home, $this->variant]))->assertCreated();
        $link = ShareLink::query()->sole();
        $url = $answer->json('url');
        $token = basename($url);

        $answer->assertExactJson([
            'link' => ['id' => $link->id, 'variantName' => 'Main', 'createdAt' => now()->toIso8601String(), 'isSwitchedOff' => false],
            'url' => route('shared.show', $token),
        ]);
        // 32 random bytes.
        $this->assertMatchesRegularExpression('/^[0-9a-f]{64}$/', $token);
        $this->assertSame(hash('sha256', $token), $link->token_hash);
        $this->assertSame($this->variant->id, $link->variant_id);
        $this->get($url)->assertOk();

        $list = $this->getJson(route('homes.share-links.index', $this->home))->assertOk()
            ->assertExactJson(['links' => [$answer->json('link')]]);
        $this->assertStringNotContainsString($token, (string) $list->getContent());
        $this->assertStringNotContainsString($link->token_hash, (string) $list->getContent());
        $this->assertStringNotContainsString($link->token_hash, (string) json_encode($link));

        $second = $this->postJson(route('homes.share-links.store', [$this->home, $this->variant]))->json('url');
        $this->assertNotSame($url, $second);
    }

    public function test_the_list_has_the_links_of_every_variant_of_this_home_only(): void
    {
        $second = Variant::factory()->for($this->home)->create(['name' => 'Second']);
        [$first] = ShareLink::createFor($this->variant);
        [$latest] = ShareLink::createFor($second);
        ShareLink::createFor(Home::factory()->for($this->home->user)->create()->variants()->sole());

        $this->getJson(route('homes.share-links.index', $this->home))
            ->assertOk()
            ->assertJsonCount(2, 'links')
            ->assertJsonPath('links.0.id', $latest->id)
            ->assertJsonPath('links.0.variantName', 'Second')
            ->assertJsonPath('links.1.id', $first->id);
    }

    public function test_a_link_can_be_switched_off_and_the_others_go_on_working(): void
    {
        [$link, $token] = ShareLink::createFor($this->variant);
        [, $other] = ShareLink::createFor($this->variant);
        $url = route('homes.share-links.destroy', [$this->home, $link]);

        $this->deleteJson($url)->assertNoContent();
        $switchedOffAt = $link->fresh()?->revoked_at;
        $this->assertNotNull($switchedOffAt);

        $this->get(route('shared.show', $token))->assertNotFound();
        $this->get(route('shared.show', $other))->assertOk();
        $this->getJson(route('homes.share-links.index', $this->home))
            ->assertJsonPath('links.0.isSwitchedOff', false)
            ->assertJsonPath('links.1.isSwitchedOff', true);

        // Doing it again changes nothing.
        $this->travel(1)->hours();
        $this->deleteJson($url)->assertNoContent();
        $this->assertEquals($switchedOffAt, $link->fresh()?->revoked_at);
    }

    public function test_another_user_can_neither_see_create_nor_switch_off_links(): void
    {
        [$link, $token] = ShareLink::createFor($this->variant);
        $other = User::factory()->create();
        $own = Home::factory()->for($other)->create();
        $this->actingAs($other);

        $this->getJson(route('homes.share-links.index', $this->home))->assertNotFound();

        // Neither directly nor through a home of their own.
        foreach ([$this->home, $own] as $home) {
            $this->postJson(route('homes.share-links.store', [$home, $this->variant]))->assertNotFound();
            $this->deleteJson(route('homes.share-links.destroy', [$home, $link]))->assertNotFound();
        }

        $this->getJson(route('homes.share-links.index', $own))->assertExactJson(['links' => []]);

        auth()->logout();
        $this->getJson(route('homes.share-links.index', $this->home))->assertUnauthorized();
        $this->postJson(route('homes.share-links.store', [$this->home, $this->variant]))->assertUnauthorized();
        $this->deleteJson(route('homes.share-links.destroy', [$this->home, $link]))->assertUnauthorized();

        $this->assertSame(1, ShareLink::query()->count());
        $this->get(route('shared.show', $token))->assertOk();
    }
}
