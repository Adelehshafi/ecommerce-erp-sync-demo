<?php

namespace App\Services;

use App\Enums\Channel;
use App\Enums\OrderStatus;
use App\Exceptions\ApiException;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Variant;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Amounts are whole Rials. An order from our own site takes the current price; an order that
 * WooCommerce has already charged brings the price the customer really paid.
 *
 * @phpstan-type Line array{sku: string, quantity: int, unit_price?: int, discount?: int}
 * @phpstan-type OrderData array{items: list<Line>, customer: array{name: string, phone: string, address?: string|null}, expected_total?: int}
 */
final class OrderService
{
    public function __construct(
        private readonly StockService $stock,
        private readonly Outbox $outbox,
    ) {}

    /**
     * @param  OrderData  $data
     * @param  bool  $paid  the customer has paid already, so the order cannot be refused any more
     */
    public function place(array $data, string $key, bool $paid = false): Order
    {
        $hash = hash('sha256', json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));

        try {
            return DB::transaction(function () use ($data, $key, $hash, $paid): Order {
                // Written first: a repeated request stops at the unique key, even in parallel.
                $order = Order::query()->create([
                    'uuid' => (string) Str::uuid(), 'number' => 'R-'.Str::upper(Str::random(8)),
                    'idempotency_key' => $key, 'request_hash' => $hash, 'status' => OrderStatus::Reserved, 'total' => 0,
                    'customer_name' => $data['customer']['name'], 'customer_phone' => $data['customer']['phone'], 'customer_address' => $data['customer']['address'] ?? null,
                ]);

                foreach ($this->lines($data['items']) as [$variant, $line]) {
                    $paid ? $this->stock->promise($variant, $line['quantity']) : $this->stock->reserve($variant, $line['quantity']);

                    // The row is locked by now, so this is the price until we commit.
                    $order->items()->create([
                        'variant_id' => $variant->id, 'quantity' => $line['quantity'],
                        'unit_price' => $line['unit_price'] ?? $variant->price, 'discount' => $line['discount'] ?? 0,
                    ]);
                }

                $order->total = $order->load('items')->amounts()['total'];

                if (isset($data['expected_total']) && $data['expected_total'] !== $order->total) {
                    throw ApiException::totalChanged($order->total);
                }

                $order->status = $this->isCovered($order) ? OrderStatus::Reserved : OrderStatus::Shortage;
                $order->save();

                if ($order->status === OrderStatus::Reserved) {
                    $this->outbox->push(Channel::Erp, $order->number);
                }

                return $order;
            }, attempts: 3);
        } catch (UniqueConstraintViolationException $e) {
            $existing = Order::query()->with('items')->firstWhere('idempotency_key', $key) ?? throw $e;

            return $paid || $existing->request_hash === $hash ? $existing : throw ApiException::idempotencyMismatch();
        }
    }

    /** The accounting software accepted the invoice, so the reserved pairs leave the shelf. */
    public function confirmInvoice(Order $order, string $invoice): void
    {
        DB::transaction(function () use ($order, $invoice): void {
            $confirmed = Order::query()->whereKey($order->id)->whereIn('status', OrderStatus::open())
                ->update(['status' => OrderStatus::Invoiced, 'erp_invoice' => $invoice]);

            if ($confirmed === 1) {
                $this->eachItem($order, fn (Variant $variant, int $quantity) => $this->stock->ship($variant, $quantity, $order->number));
            }
        }, attempts: 3);
    }

    public function cancel(Order $order): void
    {
        DB::transaction(function () use ($order): void {
            $cancelled = Order::query()->whereKey($order->id)->whereIn('status', OrderStatus::open())->update(['status' => OrderStatus::Cancelled]);

            if ($cancelled === 0) {
                // Cancelling twice is harmless; an issued invoice needs a return in the books.
                throw_if($order->refresh()->status === OrderStatus::Invoiced, ApiException::alreadyInvoiced());

                return;
            }

            if (! $this->outbox->recall(Channel::Erp, $order->number)) {
                throw ApiException::invoiceInProgress();
            }

            $this->eachItem($order, function (Variant $variant, int $quantity): void {
                $this->stock->release($variant, $quantity);
                $this->review($variant);
            });
        }, attempts: 3);
    }

    /**
     * While the shop is offline, the shop and the site can both sell the last pair. The oldest
     * orders get the stock; a newer one waits for a person and moves on if the stock comes back.
     */
    public function review(Variant $variant): void
    {
        $orders = Order::query()->with('items.variant')->whereIn('status', OrderStatus::open())
            ->whereRelation('items', 'variant_id', $variant->id)->orderBy('id')->get();

        foreach ($orders as $order) {
            $covered = $this->isCovered($order);

            if (! $covered && $order->status === OrderStatus::Reserved && $this->outbox->recall(Channel::Erp, $order->number)) {
                $order->update(['status' => OrderStatus::Shortage]);
            } elseif ($covered && $order->status === OrderStatus::Shortage) {
                $order->update(['status' => OrderStatus::Reserved]);
                $this->outbox->push(Channel::Erp, $order->number);
            }
        }
    }

    /** Is there enough on the shelf for this order and every open order before it? */
    private function isCovered(Order $order): bool
    {
        return $order->items->every(fn (OrderItem $item): bool => $item->variant()->value('on_hand') >= OrderItem::query()
            ->where('variant_id', $item->variant_id)
            ->whereHas('order', fn ($query) => $query->whereIn('status', OrderStatus::open())->where('id', '<=', $order->id))
            ->sum('quantity'));
    }

    /** @param callable(Variant, int): void $action */
    private function eachItem(Order $order, callable $action): void
    {
        foreach ($order->items()->with('variant')->orderBy('variant_id')->get() as $item) {
            $action($item->variant, $item->quantity);
        }
    }

    /**
     * Rows are always locked in the same order, so two baskets with the same shoes cannot deadlock.
     *
     * @param  list<Line>  $items
     * @return Collection<int, array{Variant, Line}>
     */
    private function lines(array $items): Collection
    {
        $variants = Variant::query()->with('product')->whereIn('sku', array_column($items, 'sku'))->get()->keyBy('sku');

        return collect($items)
            ->map(fn (array $line): array => [$variants->get($line['sku']) ?? throw new \LogicException("Unknown SKU {$line['sku']}"), $line])
            ->sortBy(fn (array $pair): int => $pair[0]->id)->values();
    }
}
