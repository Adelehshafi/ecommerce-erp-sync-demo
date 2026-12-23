<?php

namespace Tests;

use App\Models\Product;
use App\Models\User;
use App\Models\Variant;
use Closure;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

abstract class TestCase extends BaseTestCase
{
    /** @var array<string, Closure(Request): mixed> How each outside system answers; a test can swap one. */
    protected array $world = [];

    private int $sequence = 0;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'sync.accounting.driver' => 'rest', 'sync.accounting.webhook_secret' => 'shop-secret',
            'sync.site.url' => 'https://shop.test', 'sync.site.webhook_secret' => 'woo-secret',
            'sync.torob.audience' => 'sync.shop.test',
        ]);

        $this->world = [
            'accounting' => fn (Request $request) => Http::response(['number' => 'F-'.$request['external_ref']], 201),
            'site' => fn (Request $request) => Http::response(['update' => array_map(fn (array $row): array => ['id' => $row['id']], $request['update'])]),
            'torob' => fn () => Http::response(['message' => 'success']),
        ];

        Http::preventStrayRequests();
        Http::fake([
            'localhost:9000/*' => fn (Request $request) => $this->world['accounting']($request),
            'shop.test/wp-json/*' => fn (Request $request) => $this->world['site']($request),
            'api.torob.com/*' => fn (Request $request) => $this->world['torob']($request),
        ]);
    }

    /** @param array<string, mixed> $attributes */
    protected function variant(array $attributes = []): Variant
    {
        static $id = 0;
        $id++;
        $product = Product::query()->firstOrCreate(['code' => 'rahsepar-12'], ['title' => 'Rahsepar 12 Leather Sneakers', 'category' => 'Casual shoes']);
        $variant = $product->variants()->create([
            'sku' => "SKU-{$id}", 'erp_code' => (string) (1000 + $id), 'color' => 'White', 'size' => '42', 'image' => 'white.jpg',
            'price' => 28_000_000, 'cost' => 19_600_000, 'on_hand' => 5, ...$attributes,
        ])->refresh();

        foreach (['site' => "101:{$id}", 'torob' => $variant->sku] as $channel => $externalId) {
            $variant->listings()->create(['channel' => $channel, 'external_id' => $externalId, 'stock' => $variant->available(), 'price' => $variant->finalPrice()]);
        }

        return $variant;
    }

    /**
     * An event from the shop, signed like the real sender does.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  array<string, mixed>  $event
     * @return TestResponse<JsonResponse>
     */
    protected function shopSends(string $type, array $items = [], array $event = [], ?int $signedAt = null): TestResponse
    {
        $this->sequence++;
        $body = json_encode(['event_id' => "evt-{$this->sequence}", 'type' => $type, 'sequence' => $this->sequence, 'reference' => "INV-{$this->sequence}", 'items' => $items, ...$event]);
        $time = $signedAt ?? now()->getTimestamp();

        return $this->call('POST', '/api/webhooks/accounting', server: [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_SYNC_SIGNATURE' => "t={$time},v1=".hash_hmac('sha256', "{$time}.{$body}", 'shop-secret'),
        ], content: $body);
    }

    /**
     * @param  array<string, int>  $basket  sku => quantity
     * @param  array<string, mixed>  $data
     * @return TestResponse<JsonResponse>
     */
    protected function buy(array $basket, array $data = [], ?string $key = null): TestResponse
    {
        Sanctum::actingAs(new User, ['orders']);
        $variants = Variant::query()->whereIn('sku', array_keys($basket))->get()->keyBy('sku');

        return $this->postJson('/api/orders', [
            'items' => array_map(fn (string $sku, int $quantity): array => ['sku' => $sku, 'quantity' => $quantity], array_keys($basket), $basket),
            'customer' => ['name' => 'Sara Ahmadi', 'phone' => '۰۹۱۲۰۰۰۰۰۰۰', 'address' => 'Tehran'],
            'expected_total' => $variants->sum(fn (Variant $variant): int => $variant->finalPrice() * $basket[$variant->sku]), ...$data,
        ], ['Idempotency-Key' => $key ?? Str::random(20)]);
    }

    protected function asManager(): static
    {
        Sanctum::actingAs(new User, ['manage']);

        return $this;
    }

    protected function shownOn(string $channel, Variant $variant): int
    {
        return $variant->listings()->where('channel', $channel)->value('stock');
    }
}
