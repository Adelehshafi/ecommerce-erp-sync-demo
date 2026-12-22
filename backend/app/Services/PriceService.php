<?php

namespace App\Services;

use App\Enums\Channel;
use App\Exceptions\ApiException;
use App\Models\PriceHold;
use App\Models\Variant;
use App\Support\PriceGuard;
use Illuminate\Support\Facades\DB;

final class PriceService
{
    public function __construct(
        private readonly PriceGuard $guard,
        private readonly Outbox $outbox,
    ) {}

    /** Returns the hold when the price looks wrong; the old price then stays everywhere. */
    public function propose(Variant $variant, int $price, string $source): ?PriceHold
    {
        $risk = $this->guard->inspect($variant->price, $price, $variant->cost);

        if ($risk === null) {
            $this->apply($variant, $price);

            return null;
        }

        return PriceHold::query()->create([
            'variant_id' => $variant->id, 'current_price' => $variant->price, 'proposed_price' => $price,
            'risk' => $risk, 'source' => $source, 'status' => 'waiting',
        ]);
    }

    public function decide(PriceHold $hold, bool $approve): void
    {
        DB::transaction(function () use ($hold, $approve): void {
            $decided = PriceHold::query()->whereKey($hold->id)->where('status', 'waiting')->update(['status' => $approve ? 'approved' : 'rejected']);

            if ($decided === 0) {
                throw ApiException::alreadyDecided();
            }

            if ($approve) {
                $this->apply($hold->variant, $hold->proposed_price);
            }
        });
    }

    private function apply(Variant $variant, int $price): void
    {
        if ($variant->price === $price) {
            return;
        }

        DB::transaction(function () use ($variant, $price): void {
            $variant->update(['price' => $price]);
            $this->outbox->push(Channel::Site, $variant->sku);
            $this->outbox->push(Channel::Torob, $variant->sku);
        });
    }
}
