<?php

namespace Tests\Legacy;

/** The usual code this project replaces. Kept only to prove the problem. */
final class LegacyInvoice
{
    /** @return array{net: int, vat: int} */
    public static function split(int $paid): array
    {
        $net = (int) ($paid / 1.1);
        $vat = (int) ($net * 0.1);

        return ['net' => $net, 'vat' => $vat];
    }
}
