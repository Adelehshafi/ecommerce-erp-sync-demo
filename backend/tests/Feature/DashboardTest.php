<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class DashboardTest extends TestCase
{
    use RefreshDatabase;

    public function test_it_shows_the_state_of_every_channel(): void
    {
        $synced = $this->variant(['on_hand' => 5]);
        $wrong = $this->variant(['on_hand' => 5]);
        $wrong->listings()->where('channel', 'site')->update(['stock' => 8]);
        $queued = $this->variant(['on_hand' => 5]);
        $this->world['site'] = Http::failedConnection();
        $this->shopSends('invoice.created', [['code' => $queued->erp_code, 'quantity' => 1]]);

        $variants = collect($this->asManager()->getJson('/api/dashboard')->assertOk()->json('variants'))->keyBy('sku');

        $this->assertSame(['synced', 'mismatch', 'queued'], [$variants[$synced->sku]['channels']['site']['state'], $variants[$wrong->sku]['channels']['site']['state'], $variants[$queued->sku]['channels']['site']['state']]);
    }

    public function test_one_button_repairs_every_difference(): void
    {
        $wrong = $this->variant(['on_hand' => 0]);
        $wrong->listings()->update(['stock' => 2]);
        $this->variant(['on_hand' => 5]);

        $this->asManager()->postJson('/api/mismatches/repair')->assertAccepted()->assertJson(['queued' => 2]);

        $this->assertSame(0, $this->shownOn('site', $wrong));
    }

    public function test_the_seeded_shop_has_the_same_shelf_as_the_live_page(): void
    {
        $this->seed();

        $dashboard = $this->asManager()->getJson('/api/dashboard')->assertOk();

        $dashboard->assertJsonCount(20, 'variants');
        $this->assertSame(5, collect($dashboard->json('variants'))->flatMap(fn (array $variant): array => array_column($variant['channels'], 'state'))->filter(fn (string $state): bool => $state === 'mismatch')->count());
    }
}
