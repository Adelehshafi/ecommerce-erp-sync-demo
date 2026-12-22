<?php

use App\Http\Controllers\AccountingWebhookController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\OrderController;
use App\Http\Controllers\PriceController;
use App\Http\Controllers\WooCommerceWebhookController;
use App\Http\Middleware\VerifyAccountingSignature;
use App\Http\Middleware\VerifyWooCommerceSignature;
use Illuminate\Support\Facades\Route;

Route::prefix('webhooks')->middleware('throttle:machine')->group(function (): void {
    Route::post('accounting', AccountingWebhookController::class)->middleware(VerifyAccountingSignature::class);
    Route::post('woocommerce', WooCommerceWebhookController::class)->middleware(VerifyWooCommerceSignature::class);
});

// The site's own server places orders with a token that can do nothing else.
Route::post('orders', [OrderController::class, 'store'])->middleware(['auth:sanctum', 'ability:orders', 'throttle:machine']);

Route::middleware(['auth:sanctum', 'ability:manage', 'throttle:panel'])->group(function (): void {
    Route::get('dashboard', [DashboardController::class, 'show']);
    Route::post('mismatches/repair', [DashboardController::class, 'repair']);
    Route::post('messages/{message}/retry', [DashboardController::class, 'retry']);
    Route::put('variants/{variant:sku}/price', [PriceController::class, 'update']);
    Route::post('price-holds/{hold}/decision', [PriceController::class, 'decide']);
    Route::get('orders/{order:number}/invoice', [OrderController::class, 'invoice']);
    Route::post('orders/{order:number}/cancel', [OrderController::class, 'cancel']);
});
