<?php

namespace App\Support;

use DateTimeInterface;
use InvalidArgumentException;

/**
 * The 22-character tax number of an electronic invoice (tax authority document RC_DCPS.SN):
 * 6 characters memory id, 5 hex digits date, 10 hex digits serial, 1 Verhoeff check digit.
 */
final class TaxNumber
{
    private const MULTIPLICATION = [
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
        [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
        [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
        [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
    ];

    private const PERMUTATION = [
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
        [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
        [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
    ];

    private const INVERSE = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

    public static function make(string $memoryId, DateTimeInterface $date, int $serial): string
    {
        if (! preg_match('/^[A-Z0-9]{6}$/', $memoryId)) {
            throw new InvalidArgumentException('The tax memory id has six characters, A-Z and 0-9.');
        }

        $days = intdiv($date->getTimestamp(), 86400);
        $digits = preg_replace_callback('/[A-Z]/', fn (array $letter): string => (string) ord($letter[0]), $memoryId)
            .sprintf('%06d%012d', $days, $serial);

        return $memoryId.sprintf('%05X%010X', $days, $serial).self::checkDigit($digits);
    }

    private static function checkDigit(string $digits): int
    {
        $check = 0;

        foreach (str_split(strrev($digits)) as $position => $digit) {
            $check = self::MULTIPLICATION[$check][self::PERMUTATION[($position + 1) % 8][(int) $digit]];
        }

        return self::INVERSE[$check];
    }
}
