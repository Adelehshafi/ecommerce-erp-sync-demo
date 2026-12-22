<?php

namespace App\Accounting;

use App\Channels\ChannelUnavailable;
use App\Models\Order;
use App\Models\OrderItem;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/** A custom system, or a small bridge program next to a software without a web service. */
final class RestAccounting implements AccountingSoftware
{
    public function createInvoice(Order $order): string
    {
        $response = ChannelUnavailable::check(fn () => $this->http()->withHeader('Idempotency-Key', $order->uuid)->post('/invoices', [
            'external_ref' => $order->number,
            'issued_at' => $order->created_at->toIso8601String(),
            'total' => $order->total,
            'items' => $order->items->map(fn (OrderItem $item): array => [
                'code' => $item->variant->erp_code, 'quantity' => $item->quantity, 'unit_price' => $item->unit_price, 'discount' => $item->discount,
            ])->values()->all(),
        ]));

        return $response->successful() ? (string) $response->json('number') : throw new InvoiceRefused($response->json('message') ?? "HTTP {$response->status()}");
    }

    /** The Idempotency-Key already makes a repeated request return the first invoice. */
    public function findInvoice(Order $order): ?string
    {
        return null;
    }

    public function items(): array
    {
        return array_values(ChannelUnavailable::check(fn () => $this->http()->get('/items'))->json('data') ?? []);
    }

    private function http(): PendingRequest
    {
        return Http::baseUrl(config()->string('sync.accounting.rest.url'))->withToken(config()->string('sync.accounting.rest.token'))
            ->acceptJson()->connectTimeout(5)->timeout(20);
    }
}
