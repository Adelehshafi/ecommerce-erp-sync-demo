<?php

namespace Tests\Legacy;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/** The usual code this project replaces. Kept only to prove the problem. */
final class LegacyInvoiceCall
{
    public static function send(string $number, int $total): void
    {
        try {
            Http::timeout(5)->post(config('sync.accounting.rest.url').'/invoices', ['external_ref' => $number, 'total' => $total])->throw();
        } catch (Throwable $e) {
            // The customer has paid, the invoice does not exist, and nobody reads this line.
            Log::error('Invoice failed: '.$e->getMessage());
        }
    }
}
