<?php

namespace App\Channels;

use App\Enums\Channel;
use App\Models\ChannelListing;
use App\Models\Variant;
use App\Support\Rial;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Http;

/** WooCommerce REST API v3. A listing's external id is "product:variation". */
final class SiteGateway implements Gateway
{
    public function deliver(Collection $messages): array
    {
        $refused = [];
        $products = [];

        foreach (Variant::query()->with('listings')->whereIn('sku', $messages->pluck('subject'))->get() as $variant) {
            $externalId = $variant->listing(Channel::Site)?->external_id;

            if ($externalId === null) {
                $refused[$variant->sku] = __('This item has not been created on the website yet.');

                continue;
            }

            [$product, $variation] = explode(':', $externalId);
            $products[$product][(int) $variation] = $variant;
        }

        foreach ($products as $product => $variations) {
            $refused += $this->update((string) $product, $variations);
        }

        return $refused;
    }

    /**
     * Reads the real numbers from the site, so a change made by hand in its admin panel shows up.
     */
    public function refreshListings(): void
    {
        $listings = ChannelListing::query()->where('channel', Channel::Site)->whereNotNull('external_id')->get()->keyBy('external_id');

        foreach ($listings->keys()->map(fn (string $id): string => explode(':', $id)[0])->unique() as $product) {
            $response = ChannelUnavailable::check(fn () => $this->http()->get("/products/{$product}/variations", ['per_page' => 100, '_fields' => 'id,stock_quantity,regular_price']));

            foreach ($response->collect() as $row) {
                $listings->get("{$product}:{$row['id']}")?->update([
                    'stock' => max(0, (int) $row['stock_quantity']),
                    'price' => Rial::from($row['regular_price'] ?: '0', $this->currency()),
                ]);
            }
        }
    }

    /**
     * @param  array<int, Variant>  $variations  by WooCommerce variation id
     * @return array<string, string>
     */
    private function update(string $product, array $variations): array
    {
        $rows = [];

        foreach ($variations as $id => $variant) {
            // Absolute numbers, so sending the same message twice changes nothing.
            $rows[$id] = ['id' => $id, 'manage_stock' => true, 'stock_quantity' => $variant->available(), 'regular_price' => Rial::to($variant->finalPrice(), $this->currency())];
        }

        $response = ChannelUnavailable::check(fn () => $this->http()->post("/products/{$product}/variations/batch", ['update' => array_values($rows)]));

        if ($response->clientError()) {
            return array_fill_keys(array_map(fn (Variant $variant): string => $variant->sku, $variations), $response->json('message') ?? "HTTP {$response->status()}");
        }

        // WooCommerce answers 200 for the batch and hides a failed item inside it.
        $errors = $response->collect('update')->whereNotNull('error')->mapWithKeys(fn (array $row): array => [$row['id'] => $row['error']['message']])->all();
        $refused = [];

        foreach ($variations as $id => $variant) {
            if (isset($errors[$id])) {
                $refused[$variant->sku] = $errors[$id];
            } else {
                $variant->listing(Channel::Site)?->update(['stock' => $rows[$id]['stock_quantity'], 'price' => $variant->finalPrice(), 'synced_at' => now()]);
            }
        }

        return $refused;
    }

    private function http(): PendingRequest
    {
        return Http::baseUrl(config()->string('sync.site.url').'/wp-json/wc/v3')
            ->withBasicAuth(config()->string('sync.site.key'), config()->string('sync.site.secret'))
            ->acceptJson()->connectTimeout(5)->timeout(20);
    }

    private function currency(): string
    {
        return config()->string('sync.site.currency');
    }
}
