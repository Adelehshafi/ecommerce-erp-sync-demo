<?php

namespace App\Services;

use App\Enums\Channel;
use App\Enums\MovementReason;
use App\Exceptions\ApiException;
use App\Models\StockMovement;
use App\Models\Variant;

/** Every change of stock goes through here, always inside a transaction. */
final class StockService
{
    public function __construct(private readonly Outbox $outbox) {}

    public function reserve(Variant $variant, int $quantity): void
    {
        // Checking and taking are one statement, so no second buyer fits in between.
        // The row then stays locked until the transaction ends, as with lockForUpdate().
        $taken = Variant::query()->whereKey($variant->id)
            ->whereRaw('on_hand - reserved >= ?', [$quantity + $variant->heldBack()])
            ->increment('reserved', $quantity);

        if ($taken === 0) {
            throw ApiException::outOfStock($variant);
        }

        $this->announce($variant);
    }

    /** The customer has already paid on the site, so the promise counts even if the shelf is empty. */
    public function promise(Variant $variant, int $quantity): void
    {
        Variant::query()->whereKey($variant->id)->increment('reserved', $quantity);
        $this->announce($variant);
    }

    public function release(Variant $variant, int $quantity): void
    {
        Variant::query()->whereKey($variant->id)->decrement('reserved', $quantity);
        $this->announce($variant);
    }

    /** A reserved pair leaves the shelf: both numbers drop, what the site may sell stays the same. */
    public function ship(Variant $variant, int $quantity, string $reference): void
    {
        if ($this->move($variant, -$quantity, MovementReason::OnlineSale, $reference)) {
            $this->release($variant, $quantity);
        }
    }

    /** A sale or a return at the counter. */
    public function shopMovement(Variant $variant, int $change, string $reference, int $sequence): bool
    {
        // A later stock count has this movement in it already.
        if ($sequence <= $variant->count_sequence) {
            return false;
        }

        $variant->update(['stock_sequence' => max($variant->stock_sequence, $sequence)]);

        return $this->move($variant, $change, $change < 0 ? MovementReason::ShopSale : MovementReason::ShopReturn, $reference);
    }

    /**
     * An absolute number from the accounting software. A count that was taken before a sale
     * but arrives after it would bring the sold pair back, so an older count is ignored.
     */
    public function count(Variant $variant, int $onHand, string $reference, int $sequence): bool
    {
        if ($sequence <= $variant->stock_sequence) {
            return false;
        }

        $variant->update(['stock_sequence' => $sequence, 'count_sequence' => $sequence]);

        return $onHand === $variant->on_hand || $this->move($variant, $onHand - $variant->on_hand, MovementReason::Count, $reference);
    }

    /** Returns false when this exact movement is already in the ledger. */
    private function move(Variant $variant, int $change, MovementReason $reason, string $reference): bool
    {
        $written = StockMovement::query()->insertOrIgnore([
            'variant_id' => $variant->id, 'change' => $change, 'reason' => $reason->value, 'reference' => $reference, 'created_at' => now(),
        ]);

        if ($written === 0) {
            return false;
        }

        Variant::query()->whereKey($variant->id)->increment('on_hand', $change);
        $this->announce($variant);

        return true;
    }

    private function announce(Variant $variant): void
    {
        $variant->refresh();
        $this->outbox->push(Channel::Site, $variant->sku);
        $this->outbox->push(Channel::Torob, $variant->sku);
    }
}
