<?php

namespace Tests\Unit;

use App\Support\TaxNumber;
use DateTimeImmutable;
use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class TaxNumberTest extends TestCase
{
    /** Known answers from the open-source moadian client (github.com/Snapp-Market-Pro/moadian). */
    #[DataProvider('knownNumbers')]
    public function test_it_matches_known_numbers(int $serial, string $expected): void
    {
        $this->assertSame($expected, TaxNumber::make('DEF5GH', new DateTimeImmutable('2020-07-20 UTC'), $serial));
    }

    /** @return list<array{int, string}> */
    public static function knownNumbers(): array
    {
        return [[12, 'DEF5GH0481F000000000C2'], [8173, 'DEF5GH0481F0000001FED8'], [2572613409, 'DEF5GH0481F009956F7211']];
    }

    public function test_it_refuses_a_wrong_memory_id(): void
    {
        $this->expectException(InvalidArgumentException::class);
        TaxNumber::make('abc', new DateTimeImmutable, 1);
    }
}
