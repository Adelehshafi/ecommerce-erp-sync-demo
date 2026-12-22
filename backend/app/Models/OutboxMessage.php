<?php

namespace App\Models;

use App\Enums\Channel;
use App\Enums\MessageStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * @property int $id
 * @property Channel $channel
 * @property string $subject
 * @property MessageStatus $status
 * @property ?string $pending_key
 * @property int $attempts
 * @property Carbon $next_attempt_at
 * @property ?string $last_error
 * @property Carbon $created_at
 * @property Carbon $updated_at
 */
class OutboxMessage extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return ['channel' => Channel::class, 'status' => MessageStatus::class, 'attempts' => 'integer', 'next_attempt_at' => 'datetime'];
    }

    public static function keyFor(Channel $channel, string $subject): string
    {
        return "{$channel->value}:{$subject}";
    }
}
