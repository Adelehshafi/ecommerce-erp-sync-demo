<?php

namespace App\Models;

use App\Enums\OrderStatus;
use App\Support\InvoiceMath;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * @property int $id
 * @property string $uuid
 * @property string $number
 * @property string $idempotency_key
 * @property string $request_hash
 * @property string $customer_name
 * @property string $customer_phone
 * @property ?string $customer_address
 * @property int $total
 * @property OrderStatus $status
 * @property ?Carbon $invoice_requested_at
 * @property ?string $erp_invoice
 * @property Carbon $created_at
 * @property-read Collection<int, OrderItem> $items
 */
class Order extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return ['total' => 'integer', 'status' => OrderStatus::class, 'invoice_requested_at' => 'datetime'];
    }

    /** @return HasMany<OrderItem, $this> */
    public function items(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }

    /** @return array{lines: list<array{gross: int, discount: int, net: int, vat: int, total: int}>, gross: int, discount: int, net: int, vat: int, total: int} */
    public function amounts(): array
    {
        return InvoiceMath::calculate(
            $this->items->map(fn (OrderItem $item): array => ['unit_price' => $item->unit_price, 'quantity' => $item->quantity, 'discount' => $item->discount]),
            config()->integer('sync.vat_percent'),
        );
    }
}
