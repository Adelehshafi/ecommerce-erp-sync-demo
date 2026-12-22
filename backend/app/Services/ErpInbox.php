<?php

namespace App\Services;

use App\Enums\OrderStatus;
use App\Models\InboundEvent;
use App\Models\Order;
use App\Models\UnmappedCode;
use App\Models\Variant;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * Facts from the accounting software: a sale at the counter, a return, a count, a price.
 *
 * @phpstan-type Event array{event_id: string, type: string, sequence: int, reference: string, external_ref?: string|null, items: list<array{code: string, quantity?: int, on_hand?: int, price?: int}>}
 * @phpstan-type Outcome array{outcome: string, unmapped: list<string>, held: list<int>}
 */
final class ErpInbox
{
    public function __construct(
        private readonly StockService $stock,
        private readonly PriceService $prices,
        private readonly OrderService $orders,
    ) {}

    /**
     * @param  Event  $event
     * @return Outcome
     */
    public function receive(string $source, array $event): array
    {
        try {
            return DB::transaction(function () use ($source, $event): array {
                // Written first: the same event a second time stops here, even in parallel.
                $record = InboundEvent::query()->create([
                    'source' => $source, 'event_id' => $event['event_id'], 'type' => $event['type'], 'outcome' => 'applied', 'payload' => $event,
                ]);

                $result = $this->isOwnInvoice($event) ? ['outcome' => 'echo', 'unmapped' => [], 'held' => []] : $this->apply($event);
                $record->update(['outcome' => $result['outcome']]);

                return $result;
            }, attempts: 3);
        } catch (UniqueConstraintViolationException) {
            return ['outcome' => 'duplicate', 'unmapped' => [], 'held' => []];
        }
    }

    /**
     * An online order comes back as a new invoice and must not lower the stock twice. If the
     * answer to our request was lost on the way, this event is the receipt.
     *
     * @param  Event  $event
     */
    private function isOwnInvoice(array $event): bool
    {
        $order = isset($event['external_ref']) ? Order::query()->firstWhere('number', $event['external_ref']) : null;

        if ($order === null || $event['type'] !== 'invoice.created') {
            return false;
        }

        if ($order->status === OrderStatus::Cancelled) {
            // Cancelled here, recorded there: count it as a sale until the books show the return.
            $order->update(['erp_invoice' => $event['reference']]);

            return false;
        }

        $this->orders->confirmInvoice($order, $event['reference']);

        return true;
    }

    /**
     * @param  Event  $event
     * @return Outcome
     */
    private function apply(array $event): array
    {
        $items = [];

        foreach ($event['items'] as $item) {
            // One invoice may hold the same shoe on two lines.
            $quantity = ($items[$item['code']]['quantity'] ?? 0) + ($item['quantity'] ?? 0);
            $items[$item['code']] = [...$item, 'quantity' => $quantity];
        }

        $codes = array_map(strval(...), array_keys($items));
        $variants = Variant::query()->whereIn('erp_code', $codes)->orderBy('id')->lockForUpdate()->get();
        $applied = false;
        $held = [];

        foreach ($variants as $variant) {
            $item = $items[$variant->erp_code];

            if ($event['type'] === 'price.changed') {
                if ($event['sequence'] > $variant->price_sequence) {
                    $variant->update(['price_sequence' => $event['sequence']]);
                    $hold = $this->prices->propose($variant, $item['price'], 'accounting');
                    $held = [...$held, ...array_filter([$hold?->id])];
                    $applied = true;
                }

                continue;
            }

            $applied = match ($event['type']) {
                'invoice.created' => $this->stock->shopMovement($variant, -$item['quantity'], $event['reference'], $event['sequence']),
                'invoice.returned' => $this->stock->shopMovement($variant, $item['quantity'], $event['reference'], $event['sequence']),
                'stock.counted' => $this->stock->count($variant, $item['on_hand'], $event['reference'], $event['sequence']),
                default => false,
            } || $applied;

            $this->orders->review($variant);
        }

        // One unknown code must not stop the rest of the invoice.
        $unmapped = array_values(array_diff($codes, $variants->pluck('erp_code')->all()));
        array_map(UnmappedCode::note(...), $unmapped);

        return ['outcome' => $applied ? 'applied' : ($unmapped === [] ? 'stale' : 'unmapped'), 'unmapped' => $unmapped, 'held' => $held];
    }
}
