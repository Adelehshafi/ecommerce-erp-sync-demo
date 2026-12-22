<?php

namespace App\Support;

use InvalidArgumentException;

/** Everything inside this service is Rial. Other units exist only at its borders. */
final class Rial
{
    /** Rials in one unit of the currencies a Persian WooCommerce shop can use. */
    private const UNITS = ['IRR' => 1, 'IRT' => 10, 'IRHR' => 1_000, 'IRHT' => 10_000];

    public static function from(string $amount, string $currency): int
    {
        return (int) bcadd(bcmul($amount, (string) self::unit($currency), 2), '0.5');
    }

    public static function to(int $rial, string $currency): string
    {
        $unit = self::unit($currency);

        return $rial % $unit === 0 ? (string) intdiv($rial, $unit) : rtrim(bcdiv((string) $rial, (string) $unit, 4), '0');
    }

    private static function unit(string $currency): int
    {
        return self::UNITS[$currency] ?? throw new InvalidArgumentException("Unknown shop currency {$currency}");
    }
}
