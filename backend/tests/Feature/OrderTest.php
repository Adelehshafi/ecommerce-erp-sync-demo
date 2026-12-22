<?php

namespace Tests\Feature;

use App\Models\Order;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class OrderTest extends TestCase
{
    use RefreshDatabase;

    public function test_one_order_updates_the_books_the_site_and_torob(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);

        $this->buy([$shoe->sku => 2])->assertCreated()->assertJson(['total' => 61_600_000]);

        $order = Order::query()->sole();
        $this->assertSame(['invoiced', "F-{$order->number}"], [$order->status->value, $order->erp_invoice]);
        $this->assertSame([3, 0], [$shoe->refresh()->on_hand, $shoe->reserved]);
        $this->assertSame(3, $this->shownOn('site', $shoe));
        Http::assertSent(fn (Request $request) => $request->url() === 'https://shop.test/wp-json/wc/v3/products/101/variations/batch' && $request['update'][0]['stock_quantity'] === 3 && $request['update'][0]['regular_price'] === '3080000');
        Http::assertSent(fn (Request $request) => $request->url() === 'https://api.torob.com/update/webhook/v1/' && $request['items'][0]['page_unique'] === $shoe->sku);
    }

    public function test_a_sold_out_size_answers_409_and_offers_other_sizes(): void
    {
        $shoe = $this->variant(['size' => '42', 'on_hand' => 1]);
        $other = $this->variant(['size' => '43', 'on_hand' => 4]);
        $this->variant(['size' => '44', 'on_hand' => 0]);

        $this->buy([$other->sku => 1, $shoe->sku => 2])->assertConflict()->assertJson(['code' => 'OUT_OF_STOCK', 'sku' => $shoe->sku, 'available' => 1, 'other_sizes' => ['43']]);

        // The whole basket is refused, so nothing of it stays reserved.
        $this->assertSame([0, 4], [$other->refresh()->reserved, $other->on_hand]);
        $this->assertDatabaseEmpty('orders');
        $this->assertDatabaseEmpty('outbox_messages');
    }

    public function test_the_same_request_twice_makes_one_order(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);

        $first = $this->buy([$shoe->sku => 1], key: 'click')->assertCreated()->json('number');
        $this->buy([$shoe->sku => 1], key: 'click')->assertOk()->assertJson(['number' => $first]);
        $this->buy([$shoe->sku => 3], key: 'click')->assertUnprocessable()->assertJson(['code' => 'IDEMPOTENCY_KEY_REUSED']);

        $this->assertSame(4, $shoe->refresh()->on_hand);
    }

    public function test_the_customer_never_pays_a_price_they_did_not_see(): void
    {
        $shoe = $this->variant();

        $this->buy([$shoe->sku => 1], ['expected_total' => 1_000])->assertConflict()->assertJson(['code' => 'TOTAL_CHANGED', 'current_total' => 30_800_000]);
        $this->assertSame(0, $shoe->refresh()->reserved);
    }

    public function test_a_waiting_order_can_be_cancelled_and_an_invoiced_one_cannot(): void
    {
        $shoe = $this->variant(['on_hand' => 2]);
        $this->world['accounting'] = Http::failedConnection();
        $waiting = $this->buy([$shoe->sku => 1])->json('number');
        $this->assertSame(1, $shoe->refresh()->available());

        $this->asManager()->postJson("/api/orders/{$waiting}/cancel")->assertOk()->assertJson(['status' => 'cancelled']);
        $this->asManager()->postJson("/api/orders/{$waiting}/cancel")->assertOk();
        $this->assertSame([2, 0], [$shoe->refresh()->available(), $shoe->reserved]);
        $this->assertDatabaseHas('outbox_messages', ['subject' => $waiting, 'status' => 'superseded']);

        $this->world['accounting'] = fn () => Http::response(['number' => 'F-2'], 201);
        $invoiced = $this->buy([$shoe->sku => 1])->json('number');
        $this->asManager()->postJson("/api/orders/{$invoiced}/cancel")->assertConflict()->assertJson(['code' => 'ALREADY_INVOICED']);
    }

    public function test_the_invoice_adds_up_and_carries_a_tax_number(): void
    {
        $shoe = $this->variant();
        $number = $this->buy([$shoe->sku => 2])->json('number');

        $invoice = $this->asManager()->getJson("/api/orders/{$number}/invoice")->assertOk()->json();

        $this->assertSame(['gross' => 56_000_000, 'discount' => 0, 'net' => 56_000_000, 'vat' => 5_600_000, 'total' => 61_600_000], $invoice['totals']);
        $this->assertMatchesRegularExpression('/^A00000[0-9A-F]{15}\d$/', $invoice['tax_number']);
    }

    public function test_tokens_open_only_their_own_doors(): void
    {
        $shoe = $this->variant();
        $this->postJson('/api/orders')->assertUnauthorized();
        $this->getJson('/api/dashboard')->assertUnauthorized();

        $this->buy([$shoe->sku => 1])->assertCreated();
        $this->getJson('/api/dashboard')->assertForbidden();
        $this->asManager()->postJson('/api/orders')->assertForbidden();
        $this->getJson('/api/dashboard')->assertOk();
    }

    public function test_bad_input_is_explained(): void
    {
        $shoe = $this->variant();

        $this->buy([$shoe->sku => 0], ['customer' => ['name' => '', 'phone' => '123']])
            ->assertUnprocessable()->assertJsonValidationErrors(['items.0.quantity', 'customer.name', 'customer.phone']);
    }
}
