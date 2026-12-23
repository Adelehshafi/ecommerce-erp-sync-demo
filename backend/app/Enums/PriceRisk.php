<?php

namespace App\Enums;

enum PriceRisk: string
{
    case Tenfold = 'tenfold';
    case BelowFloor = 'below_floor';
    case Deviation = 'deviation';

    public function message(): string
    {
        return match ($this) {
            self::Tenfold => __('The new price is exactly ten times or one tenth of the current price. A zero was probably added or dropped, or rials and tomans were mixed up.'),
            self::BelowFloor => __('The new price is below the minimum margin.'),
            self::Deviation => __('The new price differs from the current price by more than the allowed limit.'),
        };
    }
}
