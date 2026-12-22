<?php

namespace App\Http\Middleware;

use Closure;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class VerifyTorobToken
{
    public function handle(Request $request, Closure $next): Response
    {
        return $this->isValid((string) $request->header('X-Torob-Token'))
            ? $next($request)
            : response()->json(['error' => 'token is not valid'], 401);
    }

    private function isValid(string $token): bool
    {
        // The published key is wrapped in X.509; its last 32 bytes are the Ed25519 key itself.
        $key = base64_encode(substr(base64_decode(config()->string('sync.torob.public_key')), -32));

        try {
            JWT::$timestamp = now()->getTimestamp();
            $claims = JWT::decode($token, new Key($key, 'EdDSA'));
        } catch (Throwable) {
            return false;
        }

        // The library checks exp and nbf only when they are present, and never checks aud:
        // without this line a token made for another shop would open ours.
        return isset($claims->exp, $claims->nbf) && ($claims->aud ?? null) === config()->string('sync.torob.audience');
    }
}
