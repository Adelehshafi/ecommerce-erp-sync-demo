<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\Product;
use App\Models\Variant;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\Process\Process;
use Tests\TestCase;

/**
 * Eight real processes hit the same row at the same moment. SQLite by default; run the suite with
 * DB_CONNECTION=mariadb to check the row locks of a server database as well.
 */
class ConcurrencyTest extends TestCase
{
    private const PROCESSES = 8;

    private static bool $migrated = false;

    private string $directory;

    /** @var array<string, string> */
    private array $environment = ['APP_ENV' => 'testing', 'QUEUE_CONNECTION' => 'database', 'CACHE_STORE' => 'database'];

    protected function setUp(): void
    {
        parent::setUp();

        $this->directory = sys_get_temp_dir().DIRECTORY_SEPARATOR.'race-'.Str::random(10);
        mkdir($this->directory);

        if (config('database.default') === 'sqlite') {
            // An in-memory database is private to one process, so SQLite needs a file here.
            $file = $this->directory.DIRECTORY_SEPARATOR.'race.sqlite';
            touch($file);
            config(['database.connections.sqlite.database' => $file]);
            DB::purge('sqlite');
            $this->environment += ['DB_CONNECTION' => 'sqlite', 'DB_DATABASE' => $file];
        }

        if (! self::$migrated || config('database.default') === 'sqlite') {
            $this->artisan('migrate:fresh')->assertSuccessful();
            self::$migrated = true;
        }
    }

    protected function tearDown(): void
    {
        if (config('database.default') !== 'sqlite') {
            // The other processes commit for real, so there is no transaction to roll back.
            foreach (['orders', 'products', 'inbound_events', 'outbox_messages', 'jobs', 'cache', 'cache_locks'] as $table) {
                DB::table($table)->delete();
            }
        }

        DB::purge();
        array_map('unlink', glob($this->directory.DIRECTORY_SEPARATOR.'*') ?: []);
        @rmdir($this->directory);

        parent::tearDown();
    }

    public function test_the_usual_code_sells_the_last_pair_more_than_once(): void
    {
        $this->shelf(1);

        $this->assertGreaterThan(1, $this->race('legacy')['sold'] ?? 0, 'The old code should show the problem.');
    }

    public function test_the_last_pair_is_sold_once(): void
    {
        $shoe = $this->shelf(1);

        $this->assertSame(['OUT_OF_STOCK' => 7, 'sold' => 1], $this->race('buyers'));
        $this->assertSame([1, 0], [$shoe->refresh()->reserved, $shoe->available()]);
        $this->assertSame(1, Order::query()->count());
    }

    public function test_eight_clicks_make_one_order(): void
    {
        $shoe = $this->shelf(5);

        $this->assertSame(['same order' => 7, 'sold' => 1], $this->race('double-click'));
        $this->assertSame(1, $shoe->refresh()->reserved);
    }

    public function test_one_event_delivered_eight_times_counts_once(): void
    {
        $shoe = $this->shelf(5);

        $this->assertSame(['applied' => 1, 'duplicate' => 7], $this->race('webhook'));
        $this->assertSame(4, $shoe->refresh()->on_hand);
    }

    private function shelf(int $onHand): Variant
    {
        return Product::query()->create(['code' => 'p', 'title' => 'Sneakers', 'category' => 'Shoes'])->variants()->create([
            'sku' => 'LAST-PAIR', 'erp_code' => '1042', 'color' => 'White', 'size' => '42', 'image' => 'white.jpg', 'price' => 28_000_000, 'cost' => 19_600_000, 'on_hand' => $onHand,
        ]);
    }

    /** @return array<string, int> */
    private function race(string $mode): array
    {
        $go = $this->directory.DIRECTORY_SEPARATOR.'go';
        $workers = [];

        for ($i = 0; $i < self::PROCESSES; $i++) {
            $ready = $this->directory.DIRECTORY_SEPARATOR."ready-{$i}";
            $workers[$ready] = new Process([PHP_BINARY, base_path('tests/Concurrency/worker.php'), $mode, (string) $i, $go, $ready], base_path(), $this->environment);
            $workers[$ready]->start();
        }

        for ($deadline = microtime(true) + 30; count(array_filter(array_keys($workers), 'file_exists')) < self::PROCESSES; usleep(5000)) {
            $this->assertLessThan($deadline, microtime(true), 'The processes did not start in time.');
        }

        touch($go);
        $outcomes = [];

        foreach ($workers as $worker) {
            $worker->wait();
            $this->assertTrue($worker->isSuccessful(), $worker->getErrorOutput().$worker->getOutput());
            $outcomes[] = trim($worker->getOutput());
        }

        $counts = array_count_values($outcomes);
        ksort($counts);

        return $counts;
    }
}
