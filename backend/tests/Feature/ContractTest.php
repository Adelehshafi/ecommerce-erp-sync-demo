<?php

namespace Tests\Feature;

use App\Models\PriceHold;
use Firebase\JWT\JWT;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * The live page answers from a simulator in the browser. contracts/api.json is what keeps the two
 * honest: this test compares it with real Laravel answers, and frontend/ compares it with the
 * simulator. After an intended change: UPDATE_CONTRACTS=1 php artisan test --filter=ContractTest
 */
class ContractTest extends TestCase
{
    use RefreshDatabase;

    /** @var array<string, mixed> */
    private array $shapes = [];

    public function test_the_live_page_and_this_api_speak_the_same_json(): void
    {
        $this->collectAnswers();
        $this->collectRequests();
        ksort($this->shapes);

        $file = base_path('../contracts/api.json');

        if (getenv('UPDATE_CONTRACTS')) {
            File::put($file, json_encode($this->shapes, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)."\n");
        }

        $this->assertSame(File::json($file), $this->shapes);
    }

    private function collectAnswers(): void
    {
        $shoe = $this->variant(['on_hand' => 5]);
        $last = $this->variant(['on_hand' => 1, 'color' => 'Black']);
        $this->variant(['on_hand' => 3, 'color' => 'Black', 'size' => '43']);

        $order = $this->keep('POST /api/orders', $this->buy([$shoe->sku => 1], key: 'one'));
        $this->keep('POST /api/orders', $this->buy([$shoe->sku => 1], key: 'one'));
        $this->keep('POST /api/orders OUT_OF_STOCK', $this->buy([$last->sku => 2]));
        $this->keep('POST /api/orders TOTAL_CHANGED', $this->buy([$shoe->sku => 1], ['expected_total' => 1]));
        $this->keep('POST /api/orders IDEMPOTENCY_KEY_REUSED', $this->buy([$shoe->sku => 2], key: 'one'));
        $this->keep('GET /api/orders/{number}/invoice', $this->asManager()->getJson("/api/orders/{$order->json('number')}/invoice"));

        $sale = [['code' => $shoe->erp_code, 'quantity' => 1], ['code' => 'unknown', 'quantity' => 1]];
        $this->keep('POST /api/webhooks/accounting heartbeat', $this->shopSends('heartbeat'));
        $this->keep('POST /api/webhooks/accounting', $this->shopSends('invoice.created', $sale, ['event_id' => 'x']));
        $this->keep('POST /api/webhooks/accounting', $this->shopSends('invoice.created', $sale, ['event_id' => 'x']));
        $this->keep('POST /api/webhooks/accounting', $this->shopSends('heartbeat', signedAt: 1));

        $this->asManager();
        $this->keep('PUT /api/variants/{sku}/price', $this->putJson("/api/variants/{$shoe->sku}/price", ['price' => 29_000_000]));
        $this->keep('PUT /api/variants/{sku}/price PRICE_HELD', $this->putJson("/api/variants/{$shoe->sku}/price", ['price' => 2_900_000]));
        $this->keep('GET /api/dashboard', $this->getJson('/api/dashboard'));
        $this->keep('POST /api/price-holds/{id}/decision', $this->postJson('/api/price-holds/'.PriceHold::query()->sole()->id.'/decision', ['approve' => true]));

        $this->world['accounting'] = fn () => Http::response(['message' => 'Invalid item code'], 422);
        $waiting = $this->buy([$shoe->sku => 1])->json('number');
        $this->asManager();
        $message = collect($this->getJson('/api/dashboard')->json('messages'))->firstWhere('subject', $waiting)['id'];
        $this->keep('POST /api/messages/{id}/retry', $this->postJson("/api/messages/{$message}/retry"));
        $this->keep('POST /api/orders/{number}/cancel', $this->postJson("/api/orders/{$waiting}/cancel"));
        $this->keep('POST /api/mismatches/repair', $this->postJson('/api/mismatches/repair'));

        $pair = sodium_crypto_sign_keypair();
        config(['sync.torob.public_key' => base64_encode(str_repeat("\0", 12).sodium_crypto_sign_publickey($pair))]);
        $token = JWT::encode(['aud' => 'sync.shop.test', 'nbf' => time() - 5, 'exp' => time() + 60], base64_encode(sodium_crypto_sign_secretkey($pair)), 'EdDSA');
        $this->keep('POST /torob_api/v3/products', $this->postJson('/torob_api/v3/products', ['page' => 1, 'sort' => 'date_added_desc'], ['X-Torob-Token' => $token]));
        $this->keep('POST /torob_api/v3/products', $this->postJson('/torob_api/v3/products', ['page' => 1], ['X-Torob-Token' => $token]));
    }

    private function collectRequests(): void
    {
        $sent = fn (string $part): Request => Http::recorded(fn (Request $request): bool => $request->method() === 'POST' && str_contains($request->url(), $part))->first()[0];

        $this->shapes['-> site'] = $this->shape($sent('/variations/batch')->data());
        $this->shapes['-> torob'] = $this->shape($sent('api.torob.com')->data());
        $this->shapes['-> rest'] = $this->shape($sent('localhost:9000')->data());

        Http::fake([
            'localhost:8080/*' => fn (Request $request) => Http::response(['Login' => ['Token' => 'Bearer a'], 'Success' => ['ReturnParam1' => '1']]),
            'localhost:7373/*' => Http::response(['Number' => 1], 201),
        ]);

        foreach (['holoo' => '/Invoice/Invoice', 'sepidar' => '7373/api/Invoices'] as $driver => $path) {
            config(['sync.accounting.driver' => $driver]);
            $this->buy([$this->variant()->sku => 1])->assertCreated();
            $this->shapes["-> {$driver}"] = $this->shape($sent($path)->data());
        }
    }

    /**
     * @param  TestResponse<JsonResponse>  $response
     * @return TestResponse<JsonResponse>
     */
    private function keep(string $name, TestResponse $response): TestResponse
    {
        $name .= str_contains($name, ' heartbeat') || preg_match('/ [A-Z_]+$/', $name) ? '' : " {$response->status()}";
        $this->shapes[$name] = ['status' => $response->status(), 'body' => $this->shape($response->json())];

        return $response;
    }

    /** Keys and types without the values, which change on every run. */
    private function shape(mixed $value): mixed
    {
        if (! is_array($value)) {
            return get_debug_type($value);
        }

        if (array_is_list($value)) {
            return $value === [] ? [] : [$this->shape($value[0])];
        }

        ksort($value);

        return array_map($this->shape(...), $value);
    }
}
