<?php

use App\Http\Controllers\TorobFeedController;
use App\Http\Middleware\VerifyTorobToken;
use Illuminate\Support\Facades\Route;

// Torob asks for this exact path. It is a server-to-server call without a session.
Route::post('/torob_api/v3/products', TorobFeedController::class)
    ->withoutMiddleware('web')->middleware([VerifyTorobToken::class, 'throttle:machine']);
