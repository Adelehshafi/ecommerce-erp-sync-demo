<?php

namespace App\Models;

use App\Enums\Channel;
use App\Services\ErpLink;
use App\Support\InvoiceMath;
use App\Support\PriceGuard;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * One size and colour of a product: the thing that is really on the shelf.
 *
 * @property int $id
 * @property int $product_id
 * @property string $sku
 * @property string $erp_code
 * @property string $color
 * @property string $size
 * @property string $image
 * @property int $price Rial, before VAT
 * @property int $cost Rial
 * @property int $on_hand
 * @property int $reserved
 * @property int $safety_stock
 * @property int $stock_sequence
 * @property int $count_sequence
 * @property int $price_sequence
 * @property Carbon $created_at
 * @property Carbon $updated_at
 * @property-read Product $product
 */
class Variant extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return array_fill_keys(['price', 'cost', 'on_hand', 'reserved', 'safety_stock', 'stock_sequence', 'count_sequence', 'price_sequence'], 'integer');
    }

    /** @return BelongsTo<Product, $this> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /** @return HasMany<ChannelListing, $this> */
    public function listings(): HasMany
    {
        return $this->hasMany(ChannelListing::class);
    }

    public function listing(Channel $channel): ?ChannelListing
    {
        return $this->listings->firstWhere('channel', $channel);
    }

    /** What the site may still sell: on the shelf, minus promised, minus what is held back. */
    public function available(): int
    {
        return max(0, $this->on_hand - $this->reserved - $this->heldBack());
    }

    public function heldBack(): int
    {
        return max($this->safety_stock, app(ErpLink::class)->buffer());
    }

    /** The price a customer sees and pays, in Rial. */
    public function finalPrice(): int
    {
        return $this->withVat($this->price);
    }

    /** The lowest final price that still earns the agreed margin. */
    public function floorPrice(): int
    {
        return $this->withVat(app(PriceGuard::class)->floor($this->cost));
    }

    private function withVat(int $price): int
    {
        return $price + InvoiceMath::percentOf($price, config()->integer('sync.vat_percent'));
    }

    public function title(): string
    {
        return __(':title, :color, size :size', ['title' => $this->product->title, 'color' => $this->color, 'size' => $this->size]);
    }

    public function url(): string
    {
        return config()->string('sync.site.url')."/product/{$this->product->code}/?sku={$this->sku}";
    }

    /** @return list<string> */
    public function otherSizes(): array
    {
        return self::query()->where('product_id', $this->product_id)->where('color', $this->color)->whereKeyNot($this->id)
            ->orderBy('size')->get()->filter(fn (self $variant): bool => $variant->available() > 0)->pluck('size')->values()->all();
    }
}
