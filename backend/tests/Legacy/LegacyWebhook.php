<?php

namespace Tests\Legacy;

use App\Models\Variant;

/** The usual code this project replaces. Kept only to prove the problem. */
final class LegacyWebhook
{
    /** @param array{items: list<array{code: string, quantity: int}>} $event */
    public static function receive(array $event): void
    {
        foreach ($event['items'] as $item) {
            Variant::where('erp_code', $item['code'])->decrement('on_hand', $item['quantity']);
        }
    }
}
