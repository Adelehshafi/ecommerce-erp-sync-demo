<?php

namespace App\Models;

use App\Enums\Channel;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * @property int $id
 * @property int $variant_id
 * @property Channel $channel
 * @property ?string $external_id
 * @property int $stock
 * @property int $price
 * @property ?Carbon $synced_at
 */
class ChannelListing extends Model
{
    public $timestamps = false;

    protected $guarded = [];

    protected function casts(): array
    {
        return ['channel' => Channel::class, 'stock' => 'integer', 'price' => 'integer', 'synced_at' => 'datetime'];
    }

    /** Torob shows only "available or not" and the price; the site shows the number too. */
    public function shows(Variant $variant): bool
    {
        $available = $variant->available();
        $stock = $this->channel === Channel::Torob ? ($this->stock > 0) === ($available > 0) : $this->stock === $available;

        return $stock && ($this->price === $variant->finalPrice() || ($this->channel === Channel::Torob && $available === 0));
    }
}
