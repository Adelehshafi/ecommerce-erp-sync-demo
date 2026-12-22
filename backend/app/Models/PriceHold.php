<?php

namespace App\Models;

use App\Enums\PriceRisk;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $variant_id
 * @property int $current_price
 * @property int $proposed_price
 * @property PriceRisk $risk
 * @property string $source
 * @property string $status
 * @property-read Variant $variant
 */
class PriceHold extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return ['current_price' => 'integer', 'proposed_price' => 'integer', 'risk' => PriceRisk::class];
    }

    /** @return BelongsTo<Variant, $this> */
    public function variant(): BelongsTo
    {
        return $this->belongsTo(Variant::class);
    }
}
