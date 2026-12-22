<?php

namespace Tests\Unit;

use App\Support\InvoiceMath;
use App\Support\Rial;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Tests\Legacy\LegacyInvoice;

class MoneyTest extends TestCase
{
    public function test_the_float_version_loses_two_rials(): void
    {
        $old = LegacyInvoice::split(30_800_000);
        $new = InvoiceMath::calculate([['unit_price' => 28_000_000, 'quantity' => 1, 'discount' => 0]], 10);

        $this->assertSame(30_799_998, $old['net'] + $old['vat']);
        $this->assertSame([28_000_000, 2_800_000, 30_800_000], [$new['net'], $new['vat'], $new['total']]);
    }

    public function test_lines_always_add_up_to_the_total(): void
    {
        for ($price = 10_000_001; $price < 60_000_000; $price += 777_777) {
            $invoice = InvoiceMath::calculate([
                ['unit_price' => $price, 'quantity' => 3, 'discount' => InvoiceMath::percentOf($price * 3, 15)],
                ['unit_price' => $price + 7, 'quantity' => 1, 'discount' => 0],
            ], 10);

            $this->assertSame($invoice['total'], array_sum(array_column($invoice['lines'], 'total')));
            $this->assertSame($invoice['total'], $invoice['gross'] - $invoice['discount'] + $invoice['vat']);
        }
    }

    #[DataProvider('shopAmounts')]
    public function test_shop_currencies_become_rial(string $amount, string $currency, int $rial): void
    {
        $this->assertSame($rial, Rial::from($amount, $currency));
    }

    /** @return list<array{string, string, int}> */
    public static function shopAmounts(): array
    {
        return [['3080000', 'IRT', 30_800_000], ['30800000', 'IRR', 30_800_000], ['3080', 'IRHT', 30_800_000], ['1026666.67', 'IRT', 10_266_667], ['30800.5', 'IRHR', 30_800_500]];
    }

    public function test_rial_goes_back_to_the_shop_currency(): void
    {
        $this->assertSame('3080000', Rial::to(30_800_000, 'IRT'));
        $this->assertSame('30800000', Rial::to(30_800_000, 'IRR'));
        $this->assertSame('3080.05', Rial::to(30_800_500, 'IRHT'));
    }
}
