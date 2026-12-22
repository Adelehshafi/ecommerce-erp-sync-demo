<?php

namespace App\Services;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

/** Knows when the shop was last heard from. */
final class ErpLink
{
    private const KEY = 'accounting:last-seen';

    public function seen(): void
    {
        Cache::memo()->forever(self::KEY, now()->timestamp);
    }

    public function lastSeen(): ?Carbon
    {
        $time = Cache::memo()->get(self::KEY);

        return $time === null ? null : Carbon::createFromTimestamp($time);
    }

    public function isDown(): bool
    {
        return $this->lastSeen()?->isBefore(now()->subMinutes(config()->integer('sync.offline_after_minutes'))) ?? false;
    }

    public function buffer(): int
    {
        return $this->isDown() ? config()->integer('sync.offline_buffer') : 0;
    }
}
