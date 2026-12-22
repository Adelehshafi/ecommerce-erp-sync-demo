<?php

namespace App\Channels;

use App\Models\Variant;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Http;

/**
 * Tells Torob which pages changed (product_webhook.md). Torob then reads the new values from
 * our feed, so the listing is marked as synced there and not here.
 */
final class TorobGateway implements Gateway
{
    public function deliver(Collection $messages): array
    {
        $items = Variant::query()->with('product')->whereIn('sku', $messages->pluck('subject'))->get()
            ->map(fn (Variant $variant): array => ['page_url' => $variant->url(), 'page_unique' => $variant->sku])->values()->all();

        $response = ChannelUnavailable::check(fn () => Http::withToken(config()->string('sync.torob.webhook_token'))
            ->acceptJson()->connectTimeout(5)->timeout(20)->post(config()->string('sync.torob.webhook_url'), ['items' => $items]));

        return $response->clientError()
            ? array_fill_keys(array_column($items, 'page_unique'), $response->json('error') ?? "HTTP {$response->status()}")
            : [];
    }
}
