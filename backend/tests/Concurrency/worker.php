<?php

/**
 * One buyer, or one delivery of an event, in a real operating-system process with its own
 * database connection. Usage: php worker.php <mode> <number> <go-file> <ready-file>
 */

use App\Exceptions\ApiException;
use App\Services\ErpInbox;
use App\Services\OrderService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;
use Tests\Legacy\LegacyCheckout;

require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

[, $mode, $number, $go, $ready] = $argv;
DB::connection()->getPdo();

// Wait at the line until every process is ready, then all start together.
touch($ready);
for ($deadline = microtime(true) + 30; ! file_exists($go); usleep(200)) {
    if (microtime(true) > $deadline) {
        exit('timeout');
    }
    clearstatcache(true, $go);
}

$buy = function (string $key): string {
    try {
        $order = app(OrderService::class)->place(['items' => [['sku' => 'LAST-PAIR', 'quantity' => 1]], 'customer' => ['name' => 'Guest', 'phone' => '09120000000']], $key);

        return $order->wasRecentlyCreated ? 'sold' : 'same order';
    } catch (ApiException $e) {
        return $e->errorCode;
    }
};

echo match ($mode) {
    'legacy' => LegacyCheckout::buy('LAST-PAIR') ? 'sold' : 'OUT_OF_STOCK',
    'buyers' => $buy("buyer-{$number}"),
    'double-click' => $buy('one-key'),
    'webhook' => app(ErpInbox::class)->receive('rest', [
        'event_id' => 'evt-1', 'type' => 'invoice.created', 'sequence' => 1, 'reference' => 'INV-1', 'items' => [['code' => '1042', 'quantity' => 1]],
    ])['outcome'],
    default => 'unknown mode',
};
