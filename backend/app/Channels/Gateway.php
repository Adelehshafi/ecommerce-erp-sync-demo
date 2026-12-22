<?php

namespace App\Channels;

use App\Models\OutboxMessage;
use Illuminate\Support\Collection;

interface Gateway
{
    /**
     * @param  Collection<int, OutboxMessage>  $messages
     * @return array<string, string> subject => reason, for items the other side refused for good
     *
     * @throws ChannelUnavailable when the whole batch should be tried again later
     */
    public function deliver(Collection $messages): array;
}
