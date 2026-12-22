<?php

use App\Channels\ChannelUnavailable;
use App\Channels\SiteGateway;
use App\Enums\Channel;
use App\Jobs\DeliverPending;
use App\Services\Reconciler;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('sync:sweep', function (Reconciler $reconciler): void {
    $reconciler->repair();
    array_map(DeliverPending::dispatch(...), Channel::cases());
})->purpose('Send differences and messages whose waiting time is over');

Artisan::command('sync:audit', function (SiteGateway $site, Reconciler $reconciler): void {
    try {
        $site->refreshListings();
        $this->info("{$reconciler->repair()} differences found and queued.");
    } catch (ChannelUnavailable $e) {
        $this->warn($e->getMessage());
    }
})->purpose('Compare with the real numbers on the site');

Schedule::command('sync:pull')->everyMinute()->withoutOverlapping();
Schedule::command('sync:sweep')->everyMinute()->withoutOverlapping();
Schedule::command('sync:audit')->dailyAt('04:00');
