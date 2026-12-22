<?php

namespace App\Enums;

use App\Channels\AccountingGateway;
use App\Channels\Gateway;
use App\Channels\SiteGateway;
use App\Channels\TorobGateway;

enum Channel: string
{
    case Erp = 'erp';
    case Site = 'site';
    case Torob = 'torob';

    /** WooCommerce and Torob take 100 items in one request; invoices go one at a time. */
    public function batchSize(): int
    {
        return $this === self::Erp ? 1 : 100;
    }

    /** @return class-string<Gateway> */
    public function gateway(): string
    {
        return match ($this) {
            self::Erp => AccountingGateway::class,
            self::Site => SiteGateway::class,
            self::Torob => TorobGateway::class,
        };
    }
}
