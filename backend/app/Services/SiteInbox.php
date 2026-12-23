<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Order;
use App\Models\UnmappedCode;
use App\Models\Variant;
use App\Support\Rial;

/** Orders that customers have placed and paid on the WooCommerce site. */
final class SiteInbox
{
    private const PAID = ['processing', 'on-hold', 'completed'];

    private const GONE = ['cancelled', 'refunded', 'failed'];

    public function __construct(private readonly OrderService $orders) {}

    /** @param array<string, mixed> $payload an order as the WooCommerce REST API describes it */
    public function receive(array $payload): string
    {
        $key = "woo-{$payload['id']}";

        if (in_array($payload['status'], self::GONE, true)) {
            return $this->cancel($key);
        }

        if (! in_array($payload['status'], self::PAID, true)) {
            return 'ignored';
        }

        $skus = array_column($payload['line_items'], 'sku');
        $unknown = array_diff($skus, Variant::query()->whereIn('sku', $skus)->pluck('sku')->all());

        if ($unknown !== []) {
            array_map(UnmappedCode::note(...), $unknown);

            return 'unmapped';
        }

        $this->orders->place([
            'items' => array_map(fn (array $line): array => $this->line($line, $payload['currency']), $payload['line_items']),
            'customer' => [
                'name' => trim("{$payload['billing']['first_name']} {$payload['billing']['last_name']}"),
                'phone' => (string) $payload['billing']['phone'],
                'address' => implode(', ', array_filter([$payload['billing']['city'], $payload['billing']['address_1']])),
            ],
        ], $key, paid: true);

        return 'placed';
    }

    /**
     * @param  array<string, mixed>  $line
     * @return array{sku: string, quantity: int, unit_price: int, discount: int}
     */
    private function line(array $line, string $currency): array
    {
        $quantity = (int) $line['quantity'];
        $gross = Rial::from((string) $line['subtotal'], $currency);

        // Rounded up when three pairs share an odd amount; the discount takes the difference back.
        $unit = intdiv($gross + $quantity - 1, $quantity);

        return ['sku' => $line['sku'], 'quantity' => $quantity, 'unit_price' => $unit, 'discount' => $unit * $quantity - Rial::from((string) $line['total'], $currency)];
    }

    private function cancel(string $key): string
    {
        $order = Order::query()->firstWhere('idempotency_key', $key);

        if ($order === null) {
            return 'ignored';
        }

        try {
            $this->orders->cancel($order);

            return 'cancelled';
        } catch (ApiException $e) {
            // WooCommerce switches a webhook off after five failed deliveries, so this is
            // reported as an outcome and never as an error status.
            return strtolower($e->errorCode);
        }
    }
}
