<?php

namespace Tests\Unit;

use App\Enums\PriceRisk;
use App\Support\PriceGuard;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class PriceGuardTest extends TestCase
{
    #[DataProvider('prices')]
    public function test_it_names_the_risk(int $proposed, ?PriceRisk $risk): void
    {
        $this->assertSame($risk, (new PriceGuard(25, 12))->inspect(36_500_000, $proposed, 25_900_000));
    }

    /** @return array<string, array{int, ?PriceRisk}> */
    public static function prices(): array
    {
        return [
            'same price' => [36_500_000, null],
            'normal change' => [38_000_000, null],
            'exactly 25% up' => [45_625_000, null],
            'one Rial more than 25%' => [45_625_001, PriceRisk::Deviation],
            'one zero missing, or Toman sent as Rial' => [3_650_000, PriceRisk::Tenfold],
            'one zero too many' => [365_000_000, PriceRisk::Tenfold],
            'exactly the lowest allowed price' => [29_008_000, null],
            'one Rial below it' => [29_007_999, PriceRisk::BelowFloor],
        ];
    }
}
