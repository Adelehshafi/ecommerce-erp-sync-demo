<?php

namespace App\Enums;

enum OrderStatus: string
{
    /** Stock is held; the invoice is on its way to the accounting software. */
    case Reserved = 'reserved';
    case Invoiced = 'invoiced';
    case Cancelled = 'cancelled';
    /** Paid on the site, but the shop sold the last pair first. */
    case Shortage = 'shortage';

    /** @return list<self> Orders that still hold stock. */
    public static function open(): array
    {
        return [self::Reserved, self::Shortage];
    }
}
