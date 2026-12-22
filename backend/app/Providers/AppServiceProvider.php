<?php

namespace App\Providers;

use App\Accounting\AccountingSoftware;
use App\Accounting\Holoo;
use App\Accounting\RestAccounting;
use App\Accounting\Sepidar;
use App\Support\PriceGuard;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->bind(AccountingSoftware::class, fn (): AccountingSoftware => match (config('sync.accounting.driver')) {
            'holoo' => new Holoo,
            'sepidar' => new Sepidar,
            default => new RestAccounting,
        });

        $this->app->bind(PriceGuard::class, fn (): PriceGuard => new PriceGuard(
            config()->integer('sync.max_price_change_percent'), config()->integer('sync.min_margin_percent'),
        ));
    }

    public function boot(): void
    {
        foreach (['machine' => 300, 'panel' => 120] as $name => $perMinute) {
            RateLimiter::for($name, fn (Request $request) => Limit::perMinute($perMinute)->by($name.'|'.($request->user()->id ?? $request->ip())));
        }
    }
}
