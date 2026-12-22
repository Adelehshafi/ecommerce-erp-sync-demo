<?php

namespace App\Jobs;

use App\Channels\ChannelUnavailable;
use App\Channels\Gateway;
use App\Enums\Channel;
use App\Services\Outbox;
use Illuminate\Contracts\Container\Container;
use Illuminate\Contracts\Queue\ShouldBeUniqueUntilProcessing;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Queue\Middleware\WithoutOverlapping;

final class DeliverPending implements ShouldBeUniqueUntilProcessing, ShouldQueue
{
    use Queueable;

    /** The outbox decides about retries; this job only waits for its turn. */
    public int $tries = 0;

    public int $uniqueFor = 120;

    public function __construct(public readonly Channel $channel) {}

    public function uniqueId(): string
    {
        return $this->channel->value;
    }

    /** @return list<object> */
    public function middleware(): array
    {
        // One worker per channel, or an older number could arrive after a newer one.
        return [(new WithoutOverlapping($this->channel->value))->releaseAfter(5)->expireAfter(300)];
    }

    public function handle(Outbox $outbox, Container $container): void
    {
        $gateway = $container->make($this->channel->gateway());
        assert($gateway instanceof Gateway);

        while (($batch = $outbox->claim($this->channel))->isNotEmpty()) {
            try {
                $outbox->settle($batch, $gateway->deliver($batch));
            } catch (ChannelUnavailable $e) {
                // The next message would meet the same dead line, so stop asking for now.
                $outbox->retryLater($batch, $e->getMessage());

                return;
            }
        }
    }
}
