<?php

namespace App\Console\Commands;

use App\Accounting\AccountingSoftware;
use App\Channels\ChannelUnavailable;
use App\Enums\Channel;
use App\Models\Variant;
use App\Services\ErpInbox;
use App\Services\ErpLink;
use App\Services\Outbox;
use Illuminate\Console\Command;

/** Holoo and Sepidar do not send webhooks, so we ask them what has changed. */
final class PullAccounting extends Command
{
    protected $signature = 'sync:pull';

    protected $description = 'Read stock and prices from the accounting software';

    public function handle(AccountingSoftware $software, ErpInbox $inbox, ErpLink $link, Outbox $outbox): int
    {
        // Taken before asking: a sale during the request then counts as newer than this answer.
        $sequence = now()->getTimestampMs();

        try {
            $items = collect($software->items())->keyBy('code');
        } catch (ChannelUnavailable $e) {
            $this->warn($e->getMessage());

            return self::SUCCESS;
        }

        $link->seen();
        $outbox->wake(Channel::Erp);

        $known = Variant::query()->whereIn('erp_code', $items->keys()->map(strval(...)))->get()->keyBy('erp_code');
        $changes = [
            'stock.counted' => $items->filter(fn (array $item): bool => ($known[$item['code']] ?? null)?->on_hand !== $item['on_hand']),
            'price.changed' => $items->filter(fn (array $item): bool => isset($item['price'], $known[$item['code']]) && $known[$item['code']]->price !== $item['price']),
        ];

        foreach ($changes as $type => $changed) {
            foreach ($changed->values()->chunk(500) as $part => $chunk) {
                $id = "{$type}-{$sequence}-{$part}";
                $inbox->receive(config()->string('sync.accounting.driver'), ['event_id' => $id, 'type' => $type, 'sequence' => $sequence, 'reference' => $id, 'items' => $chunk->values()->all()]);
            }
        }

        return self::SUCCESS;
    }
}
