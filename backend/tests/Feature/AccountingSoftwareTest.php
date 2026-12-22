<?php

namespace Tests\Feature;

use App\Models\Order;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** The answers below have the shape shown in each vendor's public documentation. */
class AccountingSoftwareTest extends TestCase
{
    use RefreshDatabase;

    /** @var list<Request> */
    private array $requests = [];

    private function useHoloo(callable $answer): void
    {
        config(['sync.accounting.driver' => 'holoo', 'sync.accounting.holoo.customer' => 'bBAPNA12dg0=', 'sync.accounting.holoo.bank_account' => '10200010001']);
        $this->listen('localhost:8080/TncHoloo/api', fn (Request $request) => str_ends_with($request->url(), '/Login') ? Http::response(['Login' => ['State' => 'True', 'Token' => 'Bearer abc', 'ErrorCode' => 0, 'Error' => '']]) : $answer($request));
    }

    private function useSepidar(callable $answer): void
    {
        config(['sync.accounting.driver' => 'sepidar', 'sync.accounting.sepidar.token' => 'jwt', 'sync.accounting.sepidar.integration_id' => '1042']);
        $this->listen('localhost:7373/api', $answer);
    }

    private function listen(string $host, callable $answer): void
    {
        Http::fake(["{$host}/*" => function (Request $request) use ($answer) {
            $this->requests[] = $request;

            return $answer($request);
        }]);
    }

    /** @return list<string> */
    private function calls(): array
    {
        return array_map(fn (Request $request): string => $request->method().' '.basename(parse_url($request->url(), PHP_URL_PATH)), $this->requests);
    }

    public function test_holoo_gets_an_invoice_whose_payment_equals_its_total(): void
    {
        $shoe = $this->variant(['erp_code' => 'bBAHOw5mckd7QB4O']);
        $this->useHoloo(fn () => Http::response(['Header' => 'Invoice', 'Success' => ['Id' => '1', 'ErpCode' => 'bDNzfg==', 'ReturnParam1' => '2041', 'ReturnParam2' => '100']]));

        $this->buy([$shoe->sku => 2])->assertCreated();

        $invoice = $this->requests[1]['invoiceinfo'][0];
        $line = $invoice['detailinfo'][0];
        $this->assertSame(['POST Login', 'POST Invoice'], $this->calls());
        $this->assertSame('Bearer abc', $this->requests[1]->header('Authorization')[0]);
        $this->assertSame(['1', 'bBAPNA12dg0=', 61_600_000], [$invoice['Type'], $invoice['customererpcode'], $invoice['Bank']]);
        $this->assertSame(['bBAHOw5mckd7QB4O', 2, 28_000_000, 10], [$line['ProductErpCode'], $line['few'], $line['price'], $line['levy']]);
        $this->assertDatabaseHas('orders', ['erp_invoice' => '2041', 'status' => 'invoiced']);
    }

    public function test_holoo_is_asked_first_when_an_earlier_answer_was_lost(): void
    {
        $shoe = $this->variant();
        $this->useHoloo(Http::failedConnection());
        $number = $this->buy([$shoe->sku => 1])->json('number');
        $order = Order::query()->firstWhere('number', $number);

        // Holoo did record it. There is no key to recognise it by, only date, time, customer and amount.
        $this->requests = [];
        Http::swap(new Factory);
        $this->useHoloo(fn (Request $request) => $request->method() === 'POST' ? $this->fail('A second invoice was created.') : Http::response(['invoice' => [
            ['Code' => '2040', 'Time' => $order->created_at->format('H:i:s'), 'CustomerErpCode' => 'someone-else', 'SumPrice' => '3.08E7'],
            ['Code' => '2041', 'Time' => $order->created_at->format('H:i:s'), 'CustomerErpCode' => 'bBAPNA12dg0=', 'SumPrice' => '3.08E7'],
        ]]));
        $this->travel(2)->minutes();
        $this->artisan('sync:sweep');

        $this->assertContains('GET Invoice', $this->calls());
        $this->assertDatabaseHas('orders', ['number' => $number, 'status' => 'invoiced', 'erp_invoice' => '2041']);
    }

    public function test_a_holoo_error_is_shown_to_a_person(): void
    {
        $shoe = $this->variant();
        $this->useHoloo(fn () => Http::response(['Header' => 'Invoice', 'Failure' => ['ErrorCode' => 28, 'Error' => 'کالاهای زیر فاقد موجودی میباشد']]));

        $this->buy([$shoe->sku => 1]);

        $this->assertDatabaseHas('outbox_messages', ['channel' => 'erp', 'status' => 'dead', 'last_error' => 'کالاهای زیر فاقد موجودی میباشد']);
    }

    public function test_holoo_logs_in_again_when_its_token_expires(): void
    {
        $shoe = $this->variant();
        $answers = [Http::response(null, 401), Http::response(['Success' => ['ReturnParam1' => '7']])];
        $this->useHoloo(function () use (&$answers) {
            return array_shift($answers);
        });

        $this->buy([$shoe->sku => 1]);

        $this->assertSame(['POST Login', 'POST Invoice', 'POST Login', 'POST Invoice'], $this->calls());
        $this->assertDatabaseHas('orders', ['erp_invoice' => '7']);
    }

    public function test_sepidar_gets_its_guid_and_exact_amounts(): void
    {
        $shoe = $this->variant(['erp_code' => '318']);
        $this->useSepidar(fn () => Http::response(['InvoiceID' => 9, 'Number' => 5521], 201));

        $number = $this->buy([$shoe->sku => 2])->json('number');

        $order = Order::query()->sole();
        $request = $this->requests[0];
        $this->assertSame(['109', '1042', 'Bearer jwt'], [$request->header('GenerationVersion')[0], $request->header('IntegrationID')[0], $request->header('Authorization')[0]]);
        $this->assertSame([$order->uuid, $number, 56_000_000, 5_600_000], [$request['GUID'], $request['Description'], $request['Price'], $request['Tax']]);
        $this->assertSame([318, 2, 28_000_000, 56_000_000], [$request['Items'][0]['ItemRef'], $request['Items'][0]['Quantity'], $request['Items'][0]['Fee'], $request['Items'][0]['Price']]);
        $this->assertSame('5521', $order->erp_invoice);
    }

    public function test_changes_in_sepidar_are_read_every_minute(): void
    {
        $shoe = $this->variant(['erp_code' => '318', 'on_hand' => 5]);
        $same = $this->variant(['erp_code' => '319', 'on_hand' => 2]);
        $this->useSepidar(fn (Request $request) => Http::response(str_contains($request->url(), 'PriceNoteItems')
            ? [['ItemRef' => 318, 'SaleTypeRef' => 1, 'Fee' => 30_000_000.0], ['ItemRef' => 318, 'SaleTypeRef' => 2, 'Fee' => 1.0], ['ItemRef' => 319, 'SaleTypeRef' => 1, 'Fee' => 28_000_000.0]]
            : [['ItemID' => 318, 'TotalInventory' => 4.0], ['ItemID' => 319, 'TotalInventory' => 2.0]]));

        $this->artisan('sync:pull')->assertSuccessful();

        $this->assertSame([4, 30_000_000], [$shoe->refresh()->on_hand, $shoe->price]);
        $this->assertSame(4, $this->shownOn('site', $shoe));
        $this->assertDatabaseMissing('stock_movements', ['variant_id' => $same->id]);
        $this->assertDatabaseCount('inbound_events', 2);
    }

    public function test_changes_in_holoo_are_read_every_minute(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);
        $this->useHoloo(fn () => Http::response(['product' => [['ErpCode' => $shoe->erp_code, 'Few' => '3.0', 'SellPrice' => '28000000.0'], ['ErpCode' => 'new-code', 'Few' => '1.0', 'SellPrice' => '1.0']]]));

        $this->artisan('sync:pull')->assertSuccessful();

        $this->assertSame(3, $shoe->refresh()->on_hand);
        $this->assertDatabaseHas('unmapped_codes', ['code' => 'new-code']);
    }

    public function test_a_silent_computer_does_not_break_the_schedule(): void
    {
        $this->useSepidar(Http::failedConnection());

        $this->artisan('sync:pull')->assertSuccessful();
        $this->assertDatabaseEmpty('inbound_events');
    }
}
