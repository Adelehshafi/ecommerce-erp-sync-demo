<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Tests\Legacy\LegacyInvoiceCall;
use Tests\Legacy\LegacyWebhook;
use Tests\TestCase;

/** Shows that the "before" code on the live page really has the problem it is shown for. */
class LegacyTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_usual_webhook_counts_a_repeated_sale_again(): void
    {
        $shoe = $this->variant(['on_hand' => 7]);
        $sale = ['items' => [['code' => $shoe->erp_code, 'quantity' => 1]]];

        LegacyWebhook::receive($sale);
        LegacyWebhook::receive($sale);
        LegacyWebhook::receive($sale);

        $this->assertSame(4, $shoe->refresh()->on_hand);
    }

    public function test_the_usual_call_loses_the_invoice(): void
    {
        $this->world['accounting'] = fn () => Http::response(null, 504);
        Log::shouldReceive('error')->once();

        LegacyInvoiceCall::send('R-1', 30_800_000);

        // The shop's line is fine again, but nothing is left that would try a second time.
        $this->world['accounting'] = fn () => $this->fail('Nobody should call.');
        $this->artisan('sync:sweep');
        $this->assertDatabaseEmpty('outbox_messages');
    }
}
