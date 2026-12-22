<?php

namespace App\Models;

use App\Enums\MovementReason;
use Illuminate\Database\Eloquent\Model;

/**
 * @property int $variant_id
 * @property int $change
 * @property MovementReason $reason
 * @property string $reference
 */
class StockMovement extends Model
{
    public const UPDATED_AT = null;

    protected $guarded = [];

    protected function casts(): array
    {
        return ['change' => 'integer', 'reason' => MovementReason::class];
    }
}
