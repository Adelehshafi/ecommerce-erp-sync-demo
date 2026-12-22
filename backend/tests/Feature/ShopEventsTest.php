<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\Variant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class ShopEventsTest extends TestCase
{
    use RefreshDatabase;

    /** @return array{code: string, quantity: int} */
    private function line(Variant $variant, int $quantity = 1): array
    {
        return ['code' => $variant->erp_code, 'quantity' => $quantity];
    }

    public function test_a_sale_at_the_counter_empties_the_site(): void
    {
        $shoe = $this->variant(['on_hand' => 1]);

        $this->shopSends('invoice.created', [$this->line($shoe)])->assertAccepted()->assertJson(['outcome' => 'applied']);

        $this->assertSame([0, 0], [$shoe->refresh()->on_hand, $this->shownOn('site', $shoe)]);
        $this->shopSends('invoice.returned', [$this->line($shoe)])->assertAccepted();
        $this->assertSame([1, 1], [$shoe->refresh()->on_hand, $this->shownOn('site', $shoe)]);
    }

    public function test_the_same_event_twice_counts_once(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);

        $this->shopSends('invoice.created', [$this->line($shoe)], ['event_id' => 'same'])->assertAccepted();
        $this->shopSends('invoice.created', [$this->line($shoe)], ['event_id' => 'same'])->assertOk()->assertJson(['outcome' => 'duplicate']);

        $this->assertSame(4, $shoe->refresh()->on_hand);
        $this->assertDatabaseCount('stock_movements', 1);
    }

    public function test_the_same_invoice_under_a_new_event_id_still_counts_once(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);

        $this->shopSends('invoice.created', [$this->line($shoe)], ['reference' => 'INV-77']);
        $this->shopSends('invoice.created', [$this->line($shoe)], ['reference' => 'INV-77'])->assertOk()->assertJson(['outcome' => 'stale']);

        $this->assertSame(4, $shoe->refresh()->on_hand);
    }

    public function test_a_forged_or_replayed_request_is_refused(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);

        $this->postJson('/api/webhooks/accounting', ['type' => 'heartbeat'], ['X-Sync-Signature' => 't='.time().',v1='.str_repeat('0', 64)])->assertUnauthorized();
        $this->postJson('/api/webhooks/accounting', ['type' => 'heartbeat'])->assertUnauthorized();
        $this->shopSends('invoice.created', [$this->line($shoe)], signedAt: now()->subMinutes(6)->getTimestamp())->assertUnauthorized()->assertJson(['code' => 'INVALID_SIGNATURE']);

        config(['sync.accounting.webhook_secret' => '']);
        $this->shopSends('invoice.created', [$this->line($shoe)])->assertUnauthorized();
        $this->assertSame(5, $shoe->refresh()->on_hand);
    }

    public function test_events_may_arrive_in_any_order(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);

        // Two sales, the later one first: both count.
        $this->shopSends('invoice.created', [$this->line($shoe)], ['sequence' => 12]);
        $this->shopSends('invoice.created', [$this->line($shoe)], ['sequence' => 11]);
        $this->assertSame(3, $shoe->refresh()->on_hand);

        // A count from before those sales would bring the sold pairs back.
        $this->shopSends('stock.counted', [['code' => $shoe->erp_code, 'on_hand' => 5]], ['sequence' => 10])->assertOk()->assertJson(['outcome' => 'stale']);
        $this->assertSame(3, $shoe->refresh()->on_hand);

        // A newer count is the truth, and a sale from before it is in it already.
        $this->shopSends('stock.counted', [['code' => $shoe->erp_code, 'on_hand' => 9]], ['sequence' => 20])->assertAccepted();
        $this->shopSends('invoice.created', [$this->line($shoe)], ['sequence' => 19])->assertOk()->assertJson(['outcome' => 'stale']);
        $this->assertSame(9, $shoe->refresh()->on_hand);
    }

    public function test_an_unknown_code_does_not_stop_the_rest_of_the_invoice(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);

        $this->shopSends('invoice.created', [['code' => '9999', 'quantity' => 1], $this->line($shoe), $this->line($shoe, 2)])
            ->assertAccepted()->assertJson(['outcome' => 'applied', 'unmapped' => ['9999']]);
        $this->shopSends('invoice.created', [['code' => '9999', 'quantity' => 1]])->assertOk()->assertJson(['outcome' => 'unmapped']);

        $this->assertSame(2, $shoe->refresh()->on_hand);
        $this->assertDatabaseHas('unmapped_codes', ['code' => '9999', 'seen' => 2]);
    }

    public function test_our_own_invoice_coming_back_is_not_a_second_sale(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);
        $number = $this->buy([$shoe->sku => 1])->json('number');

        $this->shopSends('invoice.created', [$this->line($shoe)], ['external_ref' => $number])->assertOk()->assertJson(['outcome' => 'echo']);

        $this->assertSame(4, $shoe->refresh()->on_hand);
    }

    public function test_the_echo_is_the_receipt_when_the_answer_was_lost(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);
        $this->world['accounting'] = Http::failedConnection();
        $number = $this->buy([$shoe->sku => 1])->json('number');

        $this->shopSends('invoice.created', [$this->line($shoe)], ['external_ref' => $number, 'reference' => 'INV-500']);

        $this->assertDatabaseHas('orders', ['number' => $number, 'status' => 'invoiced', 'erp_invoice' => 'INV-500']);
        $this->assertSame([4, 0], [$shoe->refresh()->on_hand, $shoe->reserved]);
    }

    public function test_the_last_pair_sold_twice_while_the_shop_was_offline(): void
    {
        $shoe = $this->variant(['on_hand' => 2]);
        $this->world['accounting'] = Http::failedConnection();
        $first = $this->buy([$shoe->sku => 1])->json('number');
        $second = $this->buy([$shoe->sku => 1])->json('number');

        // The line is back and tells us the shop has sold one of the two pairs.
        $this->shopSends('invoice.created', [$this->line($shoe)]);
        $this->assertSame(['reserved', 'shortage'], Order::query()->whereIn('number', [$first, $second])->orderBy('id')->get()->map(fn (Order $order) => $order->status->value)->all());

        // A customer returns a pair, and the waiting order goes on by itself.
        $this->world['accounting'] = fn () => Http::response(['number' => 'F-9'], 201);
        $this->shopSends('invoice.returned', [$this->line($shoe)]);
        $this->travel(1)->minutes();
        $this->artisan('sync:sweep');
        $this->assertDatabaseHas('orders', ['number' => $second, 'status' => 'invoiced']);
        $this->assertSame([0, 0], [$shoe->refresh()->on_hand, $shoe->reserved]);
    }

    public function test_an_invoice_recorded_for_a_cancelled_order_lowers_the_stock(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);
        $this->world['accounting'] = Http::failedConnection();
        $number = $this->buy([$shoe->sku => 1])->json('number');
        $this->asManager()->postJson("/api/orders/{$number}/cancel")->assertOk();

        $this->shopSends('invoice.created', [$this->line($shoe)], ['external_ref' => $number, 'reference' => 'INV-600'])->assertAccepted();

        $this->assertSame(4, $shoe->refresh()->on_hand);
        $this->assertDatabaseHas('orders', ['number' => $number, 'status' => 'cancelled', 'erp_invoice' => 'INV-600']);
    }

    public function test_malformed_events_are_refused(): void
    {
        $this->shopSends('invoice.created', [['code' => '1', 'quantity' => 0]])->assertUnprocessable();
        $this->shopSends('something.else', [['code' => '1']])->assertUnprocessable();
        $this->shopSends('stock.counted', [['code' => '1']])->assertUnprocessable();
    }
}
