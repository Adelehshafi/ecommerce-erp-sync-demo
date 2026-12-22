<?php

namespace App\Support;

final class Digits
{
    /** Persian and Arabic keyboards send ۰-۹ / ٠-٩, which `regex:/\d/` rejects. */
    public static function toLatin(string $value): string
    {
        return strtr($value, array_combine(
            ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹', '٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'],
            ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
        ));
    }
}
