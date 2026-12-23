<?php

namespace App\Channels;

use Closure;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use RuntimeException;

/** The other side cannot answer now. The same message may well work later. */
final class ChannelUnavailable extends RuntimeException
{
    /**
     * Sorts failures in two: a dead line, a busy server or an expired login can pass, so they
     * throw. A 4xx about the item itself will not change and goes back to the caller.
     *
     * @param  Closure(): Response  $send
     */
    public static function check(Closure $send): Response
    {
        try {
            $response = $send();
        } catch (ConnectionException $e) {
            throw new self(__('No response: :error', ['error' => $e->getMessage()]), previous: $e);
        }

        if ($response->serverError() || in_array($response->status(), [401, 403, 408, 425, 429], true)) {
            throw new self("HTTP {$response->status()}");
        }

        return $response;
    }
}
