<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** X-Sync-Signature: t=<unix time>,v1=<HMAC-SHA256 of "time.body"> */
final class VerifyAccountingSignature
{
    public function handle(Request $request, Closure $next): Response
    {
        $secret = config()->string('sync.accounting.webhook_secret');
        preg_match('/^t=(\d+),v1=([0-9a-f]{64})$/', (string) $request->header('X-Sync-Signature'), $parts);
        [, $time, $signature] = $parts + ['', '0', ''];

        // The time is signed too, so a copied request stops working after five minutes.
        $fresh = abs(now()->getTimestamp() - (int) $time) <= config()->integer('sync.accounting.webhook_tolerance_seconds');
        $valid = hash_equals(hash_hmac('sha256', "{$time}.{$request->getContent()}", $secret), $signature);

        return $secret !== '' && $fresh && $valid
            ? $next($request)
            : response()->json(['code' => 'INVALID_SIGNATURE', 'message' => __('The request signature is not valid.')], 401);
    }
}
