<?php

namespace App\Support;

use App\Enums\PriceRisk;

final class PriceGuard
{
    public function __construct(
        private readonly int $maxChangePercent,
        private readonly int $minMarginPercent,
    ) {}

    public function inspect(int $current, int $proposed, int $cost): ?PriceRisk
    {
        return match (true) {
            $proposed === $current => null,
            $proposed * 10 === $current, $proposed === $current * 10 => PriceRisk::Tenfold,
            $proposed < $this->floor($cost) => PriceRisk::BelowFloor,
            abs($proposed - $current) * 100 > $current * $this->maxChangePercent => PriceRisk::Deviation,
            default => null,
        };
    }

    /** The lowest price that still earns the agreed margin. */
    public function floor(int $cost): int
    {
        return intdiv($cost * (100 + $this->minMarginPercent) + 99, 100);
    }
}
