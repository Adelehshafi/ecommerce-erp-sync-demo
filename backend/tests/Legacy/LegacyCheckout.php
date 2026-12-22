<?php

namespace Tests\Legacy;

use App\Models\Variant;

/** The usual code this project replaces. Kept only to prove the problem. */
final class LegacyCheckout
{
    public static function buy(string $sku): bool
    {
        $variant = Variant::where('sku', $sku)->first();

        if ($variant->on_hand > 0) {
            usleep(20_000); // the time a payment or a slow query takes
            $variant->on_hand = $variant->on_hand - 1;
            $variant->save();

            return true;
        }

        return false;
    }
}
