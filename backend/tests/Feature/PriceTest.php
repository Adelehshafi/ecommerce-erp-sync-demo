<?php

namespace Tests\Feature;

use App\Models\PriceHold;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PriceTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_normal_price_reaches_the_site(): void
    {
        $shoe = $this->variant();

        $this->shopSends('price.changed', [['code' => $shoe->erp_code, 'price' => 30_000_000]])->assertAccepted()->assertJson(['held' => []]);
        $this->assertDatabaseHas('channel_listings', ['variant_id' => $shoe->id, 'channel' => 'site', 'price' => 33_000_000]);

        $this->asManager()->putJson("/api/variants/{$shoe->sku}/price", ['price' => 31_000_000])->assertAccepted()->assertJson(['final_price' => 34_100_000]);
    }

    public function test_a_missing_zero_waits_for_a_manager(): void
    {
        $shoe = $this->variant();

        $hold = $this->shopSends('price.changed', [['code' => $shoe->erp_code, 'price' => 2_800_000]])->assertAccepted()->json('held.0');
        $this->assertSame(28_000_000, $shoe->refresh()->price);
        $this->assertDatabaseHas('price_holds', ['id' => $hold, 'risk' => 'tenfold', 'status' => 'waiting']);

        $this->asManager()->postJson("/api/price-holds/{$hold}/decision", ['approve' => false])->assertOk()->assertJson(['status' => 'rejected']);
        $this->postJson("/api/price-holds/{$hold}/decision", ['approve' => true])->assertConflict()->assertJson(['code' => 'ALREADY_DECIDED']);
        $this->assertSame(28_000_000, $shoe->refresh()->price);
    }

    public function test_the_panel_is_guarded_too_and_a_manager_can_insist(): void
    {
        $shoe = $this->variant();

        $this->asManager()->putJson("/api/variants/{$shoe->sku}/price", ['price' => 20_000_000])
            ->assertUnprocessable()->assertJson(['code' => 'PRICE_HELD', 'risk' => 'below_floor', 'current_price' => 28_000_000]);

        $this->postJson('/api/price-holds/'.PriceHold::query()->sole()->id.'/decision', ['approve' => true])->assertOk();
        $this->assertSame(20_000_000, $shoe->refresh()->price);
        $this->assertDatabaseHas('channel_listings', ['variant_id' => $shoe->id, 'channel' => 'site', 'price' => 22_000_000]);
    }

    public function test_an_older_price_cannot_replace_a_newer_one(): void
    {
        $shoe = $this->variant();

        $this->shopSends('price.changed', [['code' => $shoe->erp_code, 'price' => 30_000_000]], ['sequence' => 9]);
        $this->shopSends('price.changed', [['code' => $shoe->erp_code, 'price' => 29_000_000]], ['sequence' => 8])->assertOk()->assertJson(['outcome' => 'stale']);

        $this->assertSame(30_000_000, $shoe->refresh()->price);
    }
}
