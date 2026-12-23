<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class VerifyWooCommerceSignature
{
    public function handle(Request $request, Closure $next): Response
    {
        // Saving a webhook in WooCommerce sends an unsigned test like "webhook_id=7" and needs a 200.
        if (preg_match('/^webhook_id=\d+$/', $request->getContent())) {
            return response()->json(['outcome' => 'ping']);
        }

        $secret = config()->string('sync.site.webhook_secret');
        $expected = base64_encode(hash_hmac('sha256', $request->getContent(), $secret, true));

        return $secret !== '' && hash_equals($expected, (string) $request->header('X-WC-Webhook-Signature'))
            ? $next($request)
            : response()->json(['code' => 'INVALID_SIGNATURE', 'message' => __('The request signature is not valid.')], 401);
    }
}
