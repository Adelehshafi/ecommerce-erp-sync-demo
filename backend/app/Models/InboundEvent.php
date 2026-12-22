<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * @property string $source
 * @property string $event_id
 * @property string $type
 * @property string $outcome
 */
class InboundEvent extends Model
{
    public const UPDATED_AT = null;

    protected $guarded = [];

    protected function casts(): array
    {
        return ['payload' => 'array'];
    }
}
