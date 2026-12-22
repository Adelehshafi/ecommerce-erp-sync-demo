<?php

namespace App\Services;

use App\Enums\Channel;
use App\Enums\MessageStatus;
use App\Models\ChannelListing;
use App\Models\OutboxMessage;
use App\Models\Variant;
use Illuminate\Support\LazyCollection;

/** Compares what each channel shows with what it should show, and sends only the differences. */
final class Reconciler
{
    public function __construct(private readonly Outbox $outbox) {}

    /** @return LazyCollection<int, array{sku: string, channel: Channel, shown: int, expected: int}> */
    public function differences(): LazyCollection
    {
        return Variant::query()->with('listings')->lazyById(500)->flatMap(fn (Variant $variant) => $variant->listings
            ->reject(fn (ChannelListing $listing): bool => $listing->shows($variant))
            ->map(fn (ChannelListing $listing): array => ['sku' => $variant->sku, 'channel' => $listing->channel, 'shown' => $listing->stock, 'expected' => $variant->available()]));
    }

    public function repair(): int
    {
        // A refused item waits for a person. Sending it again every minute would not help.
        $refused = OutboxMessage::query()->where('status', MessageStatus::Dead)->get()
            ->map(fn (OutboxMessage $message): string => OutboxMessage::keyFor($message->channel, $message->subject))->flip();

        $queued = 0;

        foreach ($this->differences() as $row) {
            if (! $refused->has(OutboxMessage::keyFor($row['channel'], $row['sku']))) {
                $this->outbox->push($row['channel'], $row['sku']);
                $queued++;
            }
        }

        return $queued;
    }
}
