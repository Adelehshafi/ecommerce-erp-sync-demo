<?php

namespace App\Support;

/**
 * All amounts are whole Rials in PHP integers. `$price * 0.85` as a float can come out
 * one Rial short, and the tax portal rejects an invoice whose lines do not add up.
 */
final class InvoiceMath
{
    public static function percentOf(int $amount, int $percent): int
    {
        return intdiv($amount * $percent, 100);
    }

    /**
     * @param  iterable<array{unit_price: int, quantity: int, discount: int}>  $lines
     * @return array{lines: list<array{gross: int, discount: int, net: int, vat: int, total: int}>, gross: int, discount: int, net: int, vat: int, total: int}
     */
    public static function calculate(iterable $lines, int $vatPercent): array
    {
        $rows = [];
        $sum = ['gross' => 0, 'discount' => 0, 'net' => 0, 'vat' => 0, 'total' => 0];

        foreach ($lines as $line) {
            $gross = $line['unit_price'] * $line['quantity'];
            $net = $gross - $line['discount'];
            $vat = self::percentOf($net, $vatPercent);
            $row = ['gross' => $gross, 'discount' => $line['discount'], 'net' => $net, 'vat' => $vat, 'total' => $net + $vat];
            $rows[] = $row;

            foreach ($row as $key => $amount) {
                $sum[$key] += $amount;
            }
        }

        return ['lines' => $rows, ...$sum];
    }
}
