<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\Variant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class WooCommerceTest extends TestCase
{
    use RefreshDatabase;

    /**
     * @param  array<string, mixed>  $order
     * @return TestResponse<JsonResponse>
     */
    private function wooSends(Variant $shoe, array $order = [], ?string $signature = null): TestResponse
    {
        $body = json_encode([
            'id' => 881, 'status' => 'processing', 'currency' => 'IRT',
            'billing' => ['first_name' => 'Ali', 'last_name' => 'Rezaei', 'phone' => '09120000000', 'city' => 'Shiraz', 'address_1' => '12 Eram Street'],
            'line_items' => [['sku' => $shoe->sku, 'quantity' => 2, 'subtotal' => '5600000', 'total' => '5040000']], ...$order,
        ]);

        return $this->call('POST', '/api/webhooks/woocommerce', server: [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_WC_WEBHOOK_TOPIC' => 'order.updated',
            'HTTP_X_WC_WEBHOOK_SIGNATURE' => $signature ?? base64_encode(hash_hmac('sha256', $body, 'woo-secret', true)),
        ], content: $body);
    }

    public function test_a_paid_order_becomes_an_invoice_with_the_price_the_customer_paid(): void
    {
        $shoe = $this->variant(['on_hand' => 5, 'price' => 99_000_000]);

        $this->wooSends($shoe)->assertOk()->assertJson(['outcome' => 'placed']);
        $this->wooSends($shoe, ['status' => 'completed'])->assertOk();

        $order = Order::query()->with('items')->sole();
        $this->assertSame(['invoiced', 55_440_000, 'Shiraz, 12 Eram Street'], [$order->status->value, $order->total, $order->customer_address]);
        $this->assertSame([28_000_000, 5_600_000], [$order->items[0]->unit_price, $order->items[0]->discount]);
        $this->assertSame(3, $shoe->refresh()->on_hand);
    }

    public function test_an_amount_that_does_not_divide_evenly_still_matches(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);

        $this->wooSends($shoe, ['line_items' => [['sku' => $shoe->sku, 'quantity' => 3, 'subtotal' => '1000000.1', 'total' => '1000000.1']]]);

        $this->assertSame(10_000_001, Order::query()->with('items')->sole()->amounts()['net']);
    }

    public function test_a_paid_order_without_stock_is_kept_and_flagged(): void
    {
        $shoe = $this->variant(['on_hand' => 1]);

        $this->wooSends($shoe)->assertOk()->assertJson(['outcome' => 'placed']);

        $this->assertDatabaseHas('orders', ['status' => 'shortage']);
        $this->assertSame(0, $this->shownOn('site', $shoe));
        $this->assertDatabaseMissing('outbox_messages', ['channel' => 'erp']);
    }

    public function test_a_cancelled_order_gives_the_shoes_back(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);
        $this->world['accounting'] = Http::failedConnection();
        $this->wooSends($shoe);
        $this->assertSame(3, $this->shownOn('site', $shoe));

        $this->wooSends($shoe, ['status' => 'cancelled'])->assertOk()->assertJson(['outcome' => 'cancelled']);
        $this->assertSame(5, $this->shownOn('site', $shoe));
    }

    public function test_a_refund_after_the_invoice_is_an_outcome_and_not_an_error(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);
        $this->wooSends($shoe);

        $this->wooSends($shoe, ['status' => 'refunded'])->assertOk()->assertJson(['outcome' => 'already_invoiced']);
    }

    public function test_unpaid_and_unknown_orders_change_nothing(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);

        $this->wooSends($shoe, ['status' => 'pending'])->assertOk()->assertJson(['outcome' => 'ignored']);
        $this->wooSends($shoe, ['line_items' => [['sku' => 'NOT-OURS', 'quantity' => 1, 'subtotal' => '1', 'total' => '1']]])->assertOk()->assertJson(['outcome' => 'unmapped']);

        $this->assertDatabaseEmpty('orders');
        $this->assertDatabaseHas('unmapped_codes', ['code' => 'NOT-OURS']);
    }

    public function test_the_signature_is_required_except_for_the_first_ping(): void
    {
        $shoe = $this->variant();

        $this->wooSends($shoe, signature: 'wrong')->assertUnauthorized();
        $this->call('POST', '/api/webhooks/woocommerce', server: ['CONTENT_TYPE' => 'application/x-www-form-urlencoded'], content: 'webhook_id=7')->assertOk()->assertJson(['outcome' => 'ping']);
        $this->assertDatabaseEmpty('orders');
    }
}
