<?php

namespace Tests\Feature;

use App\Enums\MessageStatus;
use App\Jobs\DeliverPending;
use App\Models\OutboxMessage;
use App\Services\ErpLink;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class OutboxTest extends TestCase
{
    use RefreshDatabase;

    public function test_an_invoice_waits_2_5_and_15_minutes_and_leaves_when_the_line_is_back(): void
    {
        $shoe = $this->variant();
        $this->world['accounting'] = fn () => Http::response(null, 504);
        $number = $this->buy([$shoe->sku => 1])->assertCreated()->json('number');

        foreach ([2, 5, 15, 15] as $tries => $minutes) {
            $message = OutboxMessage::query()->where('subject', $number)->sole();
            $this->assertSame([MessageStatus::Pending, $tries + 1, 'HTTP 504'], [$message->status, $message->attempts, $message->last_error]);
            $this->assertEqualsWithDelta($minutes, now()->diffInMinutes($message->next_attempt_at), 0.1);

            $this->travel($minutes)->minutes();
            $this->artisan('sync:sweep');
        }

        $this->world['accounting'] = fn () => Http::response(['number' => 'F-1'], 201);
        $this->shopSends('heartbeat')->assertOk()->assertJson(['outcome' => 'alive']);

        $this->assertDatabaseHas('orders', ['number' => $number, 'status' => 'invoiced', 'erp_invoice' => 'F-1']);
    }

    public function test_only_a_message_older_than_two_days_is_given_up(): void
    {
        $shoe = $this->variant();
        $this->world['accounting'] = Http::failedConnection();
        $number = $this->buy([$shoe->sku => 1])->json('number');

        $this->travel(47)->hours();
        $this->artisan('sync:sweep');
        $this->assertDatabaseHas('outbox_messages', ['subject' => $number, 'status' => 'pending']);

        $this->travel(2)->hours();
        $this->artisan('sync:sweep');
        $this->assertDatabaseHas('outbox_messages', ['subject' => $number, 'status' => 'dead']);
    }

    public function test_a_refused_invoice_waits_for_a_person_and_can_be_sent_again(): void
    {
        $shoe = $this->variant();
        $this->world['accounting'] = fn () => Http::response(['message' => 'کد کالا معتبر نیست'], 422);
        $number = $this->buy([$shoe->sku => 1])->json('number');

        $message = OutboxMessage::query()->where('subject', $number)->sole();
        $this->assertSame([MessageStatus::Dead, 'کد کالا معتبر نیست'], [$message->status, $message->last_error]);

        $this->world['accounting'] = fn () => Http::response(['number' => 'F-1'], 201);
        $this->asManager()->postJson("/api/messages/{$message->id}/retry")->assertAccepted()->assertJson(['status' => 'delivered']);
        $this->assertDatabaseHas('orders', ['number' => $number, 'status' => 'invoiced']);
        $this->postJson("/api/messages/{$message->id}/retry")->assertConflict();
    }

    public function test_many_changes_of_one_shoe_need_one_message(): void
    {
        $shoe = $this->variant(['on_hand' => 9]);
        Queue::fake();

        for ($i = 0; $i < 4; $i++) {
            $this->shopSends('invoice.created', [['code' => $shoe->erp_code, 'quantity' => 1]]);
        }

        $this->assertSame(1, OutboxMessage::query()->where('channel', 'site')->count());
        Queue::assertPushed(DeliverPending::class, 2);
    }

    public function test_a_failed_item_does_not_hide_behind_a_successful_batch(): void
    {
        $good = $this->variant(['on_hand' => 5]);
        $bad = $this->variant(['on_hand' => 5]);
        $this->world['site'] = fn (Request $request) => Http::response(['update' => array_map(fn (array $row): array => "101:{$row['id']}" === $bad->listings()->where('channel', 'site')->value('external_id')
            ? ['id' => $row['id'], 'error' => ['code' => 'woocommerce_rest_product_variation_invalid_id', 'message' => 'Invalid ID.']] : ['id' => $row['id']], $request['update'])]);

        $this->shopSends('invoice.created', [['code' => $good->erp_code, 'quantity' => 1], ['code' => $bad->erp_code, 'quantity' => 1]]);

        $this->assertDatabaseHas('outbox_messages', ['channel' => 'site', 'subject' => $good->sku, 'status' => 'delivered']);
        $this->assertDatabaseHas('outbox_messages', ['channel' => 'site', 'subject' => $bad->sku, 'status' => 'dead', 'last_error' => 'Invalid ID.']);

        // The minute sweep repairs differences, but it does not keep repeating a refused item.
        $this->artisan('sync:sweep');
        $this->assertSame(1, OutboxMessage::query()->where('subject', $bad->sku)->where('channel', 'site')->count());

        // The next real change tries again, and a success settles the old failure.
        $this->world['site'] = fn () => Http::response(['update' => []]);
        $this->shopSends('invoice.created', [['code' => $bad->erp_code, 'quantity' => 1]]);
        $this->assertDatabaseMissing('outbox_messages', ['status' => 'dead']);
    }

    public function test_a_message_left_by_a_crashed_worker_is_picked_up(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);
        $shoe->update(['on_hand' => 3]);
        OutboxMessage::query()->create(['channel' => 'site', 'subject' => $shoe->sku, 'status' => 'sending', 'attempts' => 1, 'claim' => 'dead-worker', 'next_attempt_at' => now()]);

        $this->travel(6)->minutes();
        $this->artisan('sync:sweep');

        $this->assertSame(3, $this->shownOn('site', $shoe));
    }

    public function test_the_last_pairs_leave_the_site_while_the_shop_is_offline(): void
    {
        $last = $this->variant(['on_hand' => 1]);
        $many = $this->variant(['on_hand' => 6]);
        $this->shopSends('heartbeat');
        $this->artisan('sync:sweep');
        $this->assertSame([1, 6], [$this->shownOn('site', $last), $this->shownOn('site', $many)]);

        $this->world['accounting'] = Http::failedConnection();
        $this->travel(4)->minutes();
        $this->artisan('sync:sweep');
        $this->assertTrue(app(ErpLink::class)->isDown());
        $this->assertSame([0, 5], [$this->shownOn('site', $last), $this->shownOn('site', $many)]);
        $this->buy([$last->sku => 1])->assertConflict()->assertJson(['available' => 0]);

        $this->shopSends('heartbeat');
        $this->artisan('sync:sweep');
        $this->assertSame([1, 6], [$this->shownOn('site', $last), $this->shownOn('site', $many)]);
    }

    public function test_a_number_changed_by_hand_on_the_site_is_found_and_corrected(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);
        [, $variation] = explode(':', $shoe->listings()->where('channel', 'site')->value('external_id'));
        $sent = [];
        $this->world['site'] = function (Request $request) use ($variation, &$sent) {
            if ($request->method() === 'GET') {
                return Http::response([['id' => (int) $variation, 'stock_quantity' => 50, 'regular_price' => '3080000']]);
            }

            $sent[] = $request['update'][0]['stock_quantity'];

            return Http::response(['update' => []]);
        };

        $this->artisan('sync:audit')->expectsOutputToContain('1 differences');

        $this->assertSame([5], $sent);
    }
}
