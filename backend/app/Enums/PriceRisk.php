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
            self::Tenfold => 'قیمت جدید دقیقاً ده برابر یا یک‌دهم قیمت فعلی است. احتمالاً ریال و تومان جابه‌جا شده یا یک صفر کم و زیاد است.',
            self::BelowFloor => 'قیمت جدید از کف سود تعیین‌شده پایین‌تر است.',
            self::Deviation => 'اختلاف قیمت جدید با قیمت فعلی از حد مجاز بیشتر است.',
        };
    }
}
