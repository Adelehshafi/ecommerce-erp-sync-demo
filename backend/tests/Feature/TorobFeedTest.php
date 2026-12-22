<?php

namespace Tests\Feature;

use App\Models\Variant;
use Firebase\JWT\JWT;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\JsonResponse;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class TorobFeedTest extends TestCase
{
    use RefreshDatabase;

    private string $privateKey;

    protected function setUp(): void
    {
        parent::setUp();

        // Our own key pair plays Torob's part. The twelve bytes are the fixed X.509 header of Ed25519.
        $pair = sodium_crypto_sign_keypair();
        $this->privateKey = base64_encode(sodium_crypto_sign_secretkey($pair));
        config(['sync.torob.public_key' => base64_encode(hex2bin('302a300506032b6570032100').sodium_crypto_sign_publickey($pair))]);
    }

    /**
     * @param  array<string, mixed>  $body
     * @param  array<string, mixed>  $claims
     * @return TestResponse<JsonResponse>
     */
    private function torobAsks(array $body, array $claims = []): TestResponse
    {
        $claims = array_filter(['aud' => 'sync.shop.test', 'nbf' => now()->getTimestamp() - 10, 'exp' => now()->getTimestamp() + 60, ...$claims]);

        return $this->postJson('/torob_api/v3/products', $body, ['X-Torob-Token' => JWT::encode($claims, $this->privateKey, 'EdDSA'), 'X-Torob-Token-Version' => '1']);
    }

    public function test_a_page_has_the_fields_torob_asks_for(): void
    {
        $shoe = $this->variant(['on_hand' => 3]);
        $soldOut = $this->variant(['on_hand' => 0, 'size' => '43']);

        $answer = $this->torobAsks(['page' => 1, 'sort' => 'date_added_desc'])->assertOk()
            ->assertJson(['api_version' => 'torob_api_v3', 'current_page' => 1, 'total' => 2, 'max_pages' => 1, 'next_cursor' => null]);

        $products = array_column($answer->json('products'), null, 'page_unique');
        $this->assertSame([3_080_000, true], [$products[$shoe->sku]['current_price'], $products[$shoe->sku]['availability']]);
        $this->assertSame([0, false], [$products[$soldOut->sku]['current_price'], $products[$soldOut->sku]['availability']]);
        $this->assertSame(['rahsepar-12', "https://shop.test/product/rahsepar-12/?sku={$shoe->sku}", ['https://shop.test/images/white.jpg']], [$products[$shoe->sku]['product_group_id'], $products[$shoe->sku]['page_url'], $products[$shoe->sku]['image_links']]);
        $this->assertStringEndsWith('+03:30', $products[$shoe->sku]['date_added']);
    }

    public function test_reading_the_feed_marks_what_torob_now_shows(): void
    {
        $shoe = $this->variant(['on_hand' => 3]);
        $shoe->update(['on_hand' => 0]);

        $this->torobAsks(['page_uniques' => [$shoe->sku]])->assertJson(['total' => 1]);

        $this->assertSame(0, $this->shownOn('torob', $shoe));
    }

    public function test_products_can_be_asked_by_address_or_code(): void
    {
        $shoe = $this->variant();
        $this->variant();

        $this->torobAsks(['page_urls' => [$shoe->url()]])->assertJsonPath('products.0.page_unique', $shoe->sku)->assertJson(['total' => 1]);
        $this->torobAsks(['page_uniques' => ['deleted']])->assertOk()->assertExactJson(['api_version' => 'torob_api_v3', 'current_page' => 1, 'total' => 0, 'max_pages' => 1, 'next_cursor' => null, 'products' => []]);
    }

    public function test_the_cursor_walks_through_every_product_once(): void
    {
        $first = $this->variant();
        Variant::query()->insert(array_map(fn (int $i): array => [...$first->only(['product_id', 'color', 'size', 'image', 'price', 'cost']), 'sku' => "BULK-{$i}", 'erp_code' => "B{$i}", 'created_at' => now(), 'updated_at' => now()], range(1, 204)));

        $seen = [];
        $body = ['sort' => 'product_id_desc'];

        do {
            $answer = $this->torobAsks($body)->assertOk()->json();
            $seen = [...$seen, ...array_column($answer['products'], 'page_unique')];
            $body['cursor'] = $answer['next_cursor'];
        } while ($answer['next_cursor'] !== null);

        $this->assertCount(205, $seen);
        $this->assertCount(205, array_unique($seen));
        $this->torobAsks(['page' => 3, 'sort' => 'date_updated_desc'])->assertJson(['total' => 205, 'max_pages' => 3])->assertJsonCount(5, 'products');
    }

    /** @param array<string, mixed> $body */
    #[DataProvider('incompleteRequests')]
    public function test_a_missing_parameter_is_never_guessed(array $body, string $error): void
    {
        $this->torobAsks($body)->assertBadRequest()->assertExactJson(['error' => $error]);
    }

    /** @return list<array{array<string, mixed>, string}> */
    public static function incompleteRequests(): array
    {
        return [
            [[], 'sort parameter is not provided'],
            [['page' => 1], 'sort parameter is not provided'],
            [['sort' => 'cheapest', 'page' => 1], 'sort parameter is not valid'],
            [['sort' => 'date_added_desc'], 'page parameter is not provided'],
            [['sort' => 'date_added_desc', 'page' => 0], 'page parameter is not valid'],
            [['sort' => 'product_id_desc', 'cursor' => 'x'], 'cursor parameter is not valid'],
            [['page_uniques' => []], 'the list must have 1 to 100 items'],
        ];
    }

    /** @param array<string, mixed> $claims */
    #[DataProvider('badTokens')]
    public function test_a_wrong_token_is_refused(array $claims): void
    {
        $this->torobAsks(['page' => 1, 'sort' => 'date_added_desc'], $claims)->assertUnauthorized();
    }

    /** @return array<string, array{array<string, mixed>}> */
    public static function badTokens(): array
    {
        return [
            'made for another shop' => [['aud' => 'other-shop.test']],
            'expired' => [['exp' => 1_000_000]],
            'not valid yet' => [['nbf' => 4_000_000_000]],
            'without an end' => [['exp' => null]],
        ];
    }

    public function test_a_token_for_another_shop_fails_even_with_a_forged_host(): void
    {
        $this->withServerVariables(['HTTP_HOST' => 'other-shop.test'])->torobAsks(['page' => 1, 'sort' => 'date_added_desc'], ['aud' => 'other-shop.test'])->assertUnauthorized();
        $this->postJson('/torob_api/v3/products', ['page' => 1, 'sort' => 'date_added_desc'])->assertUnauthorized();
    }
}
