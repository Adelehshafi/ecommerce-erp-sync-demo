<?php

namespace App\Services;

use App\Enums\Channel;
use App\Enums\MessageStatus;
use App\Jobs\DeliverPending;
use App\Models\OutboxMessage;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Transactional outbox: a message is saved in the same transaction as the change it
 * announces, so a crash or a dead line can delay a message but never lose it.
 */
final class Outbox
{
    /** A message names an item, not a number: the latest stock is read when it is sent. */
    public function push(Channel $channel, string $subject): void
    {
        // When a message for this item already waits, touching it locks it until we commit.
        // Without the lock a worker could take it now and still send the old number.
        OutboxMessage::query()->upsert([[
            'channel' => $channel->value,
            'subject' => $subject,
            'status' => MessageStatus::Pending->value,
            'pending_key' => OutboxMessage::keyFor($channel, $subject),
            'next_attempt_at' => now(),
        ]], ['pending_key'], ['updated_at']);

        DeliverPending::dispatch($channel)->afterCommit();
    }

    /**
     * Takes the next messages for this worker only.
     *
     * @return Collection<int, OutboxMessage>
     */
    public function claim(Channel $channel): Collection
    {
        $this->rescueAbandoned($channel);

        $claim = (string) Str::uuid();
        $due = $this->waiting($channel)->where('next_attempt_at', '<=', now())->orderBy('id')->limit($channel->batchSize())->pluck('id');

        // Two workers may read the same ids; only one of them still finds them pending here.
        $this->waiting($channel)->whereKey($due)->update([
            'status' => MessageStatus::Sending, 'claim' => $claim, 'pending_key' => null, 'attempts' => DB::raw('attempts + 1'),
        ]);

        return OutboxMessage::query()->where('claim', $claim)->orderBy('id')->get()->toBase();
    }

    /**
     * @param  Collection<int, OutboxMessage>  $batch
     * @param  array<string, string>  $refused  subject => reason; asking again would get the same answer
     */
    public function settle(Collection $batch, array $refused): void
    {
        foreach ($batch as $message) {
            $reason = $refused[$message->subject] ?? null;
            $message->update(['status' => $reason === null ? MessageStatus::Delivered : MessageStatus::Dead, 'last_error' => $reason, 'claim' => null]);
        }

        // An older failure of the same item is settled by a newer success.
        OutboxMessage::query()->where('channel', $batch->first()?->channel)->where('status', MessageStatus::Dead)
            ->whereIn('subject', $batch->pluck('subject')->diff(array_keys($refused)))->update(['status' => MessageStatus::Superseded]);
    }

    /** @param Collection<int, OutboxMessage> $batch */
    public function retryLater(Collection $batch, string $error): void
    {
        $waits = config()->array('sync.retry_minutes');
        $oldest = now()->subHours(config()->integer('sync.give_up_after_hours'));

        foreach ($batch as $message) {
            $message->fill(['claim' => null, 'last_error' => Str::limit($error, 240)]);

            $message->created_at->isBefore($oldest)
                ? $message->update(['status' => MessageStatus::Dead])
                : $this->requeue($message, $waits[min($message->attempts, count($waits)) - 1]);
        }
    }

    /** The other side answers again, so nobody has to sit out the rest of the wait. */
    public function wake(Channel $channel): void
    {
        if ($this->waiting($channel)->where('next_attempt_at', '>', now())->update(['next_attempt_at' => now()]) > 0) {
            DeliverPending::dispatch($channel)->afterCommit();
        }
    }

    public function revive(OutboxMessage $message): void
    {
        $message->fill(['attempts' => 0, 'created_at' => now()]);
        $this->requeue($message, 0);
        DeliverPending::dispatch($message->channel)->afterCommit();
    }

    /** Takes back a message that has not left yet. False means it is on its way right now. */
    public function recall(Channel $channel, string $subject): bool
    {
        OutboxMessage::query()->where('pending_key', OutboxMessage::keyFor($channel, $subject))
            ->update(['status' => MessageStatus::Superseded, 'pending_key' => null]);

        return OutboxMessage::query()->where('channel', $channel)->where('subject', $subject)
            ->where('status', MessageStatus::Sending)->doesntExist();
    }

    private function requeue(OutboxMessage $message, int $minutes): void
    {
        try {
            $message->update([
                'status' => MessageStatus::Pending,
                'pending_key' => OutboxMessage::keyFor($message->channel, $message->subject),
                'next_attempt_at' => now()->addMinutes($minutes),
            ]);
        } catch (UniqueConstraintViolationException) {
            // The item changed again meanwhile, and that newer message is already waiting.
            $message->update(['status' => MessageStatus::Superseded, 'pending_key' => null]);
        }
    }

    /** A worker that died in the middle of a delivery leaves its messages in "sending". */
    private function rescueAbandoned(Channel $channel): void
    {
        OutboxMessage::query()->where('channel', $channel)->where('status', MessageStatus::Sending)
            ->where('updated_at', '<', now()->subMinutes(5))->get()
            ->each(fn (OutboxMessage $message) => $this->requeue($message, 0));
    }

    /** @return Builder<OutboxMessage> */
    private function waiting(Channel $channel): Builder
    {
        return OutboxMessage::query()->where('channel', $channel)->where('status', MessageStatus::Pending);
    }
}
