<?php

namespace App\Http\Controllers;

use App\Enums\Channel;
use App\Models\ChannelListing;
use App\Models\Variant;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Torob Product API v3: github.com/torob/Torob-Sync, file product_api_v3 */
final class TorobFeedController extends Controller
{
    private const PAGE_SIZE = 100;

    private const SORTS = ['date_added_desc' => 'created_at', 'date_updated_desc' => 'updated_at', 'product_id_desc' => 'id'];

    public function __invoke(Request $request): JsonResponse
    {
        $input = $request->json()->all();

        return match (true) {
            isset($input['page_uniques']) => $this->some($input['page_uniques']),
            isset($input['page_urls']) => $this->some(array_map($this->skuOf(...), (array) $input['page_urls'])),
            // The specification forbids default values: a missing parameter is an error.
            ! isset($input['sort']) => $this->error('sort parameter is not provided'),
            ! isset(self::SORTS[$input['sort']]) => $this->error('sort parameter is not valid'),
            isset($input['page']) => $this->page($input['page'], self::SORTS[$input['sort']]),
            $input['sort'] === 'product_id_desc' => $this->afterCursor($input['cursor'] ?? null),
            default => $this->error('page parameter is not provided'),
        };
    }

    private function some(mixed $skus): JsonResponse
    {
        if (! is_array($skus) || $skus === [] || count($skus) > self::PAGE_SIZE) {
            return $this->error('the list must have 1 to 100 items');
        }

        $variants = $this->variants()->whereIn('sku', array_filter($skus, is_string(...)))->get();

        return $this->answer($variants, ['current_page' => 1, 'total' => $variants->count(), 'max_pages' => 1, 'next_cursor' => null]);
    }

    private function page(mixed $page, string $column): JsonResponse
    {
        if (! is_int($page) || $page < 1) {
            return $this->error('page parameter is not valid');
        }

        $total = Variant::query()->count();
        $variants = $this->variants()->orderByDesc($column)->orderByDesc('id')->forPage($page, self::PAGE_SIZE)->get();

        return $this->answer($variants, ['current_page' => $page, 'total' => $total, 'max_pages' => max(1, (int) ceil($total / self::PAGE_SIZE)), 'next_cursor' => null]);
    }

    private function afterCursor(mixed $cursor): JsonResponse
    {
        if ($cursor !== null && ! (is_string($cursor) && ctype_digit($cursor))) {
            return $this->error('cursor parameter is not valid');
        }

        // One extra row shows whether there is a next page.
        $rows = $this->variants()->when($cursor !== null, fn ($query) => $query->where('id', '<', (int) $cursor))->orderByDesc('id')->limit(self::PAGE_SIZE + 1)->get();
        $page = $rows->take(self::PAGE_SIZE);

        return $this->answer($page, ['total' => null, 'max_pages' => null, 'next_cursor' => $rows->count() > self::PAGE_SIZE ? (string) $page->last()?->id : null]);
    }

    /**
     * @param  Collection<int, Variant>  $variants
     * @param  array<string, int|string|null>  $paging
     */
    private function answer(Collection $variants, array $paging): JsonResponse
    {
        // Torob has read these values now, so this is what it will show.
        ChannelListing::query()->upsert($variants->map(fn (Variant $variant): array => [
            'variant_id' => $variant->id, 'channel' => Channel::Torob->value, 'stock' => $variant->available(), 'price' => $variant->finalPrice(), 'synced_at' => now(),
        ])->all(), ['variant_id', 'channel'], ['stock', 'price', 'synced_at']);

        return response()->json(['api_version' => 'torob_api_v3', ...$paging, 'products' => $variants->map($this->product(...))->values()]);
    }

    /** @return array<string, mixed> */
    private function product(Variant $variant): array
    {
        $available = $variant->available() > 0;

        return [
            'page_unique' => $variant->sku,
            'page_url' => $variant->url(),
            'product_group_id' => $variant->product->code,
            'title' => $variant->title(),
            // Whole Toman, and 0 when it cannot be bought.
            'current_price' => $available ? intdiv($variant->finalPrice(), 10) : 0,
            'availability' => $available,
            'category_name' => $variant->product->category,
            'image_links' => [config()->string('sync.site.url')."/images/{$variant->image}"],
            'spec' => [__('Color') => $variant->color, __('Size') => $variant->size],
            'date_added' => $variant->created_at->setTimezone('Asia/Tehran')->toIso8601String(),
            'date_updated' => $variant->updated_at->setTimezone('Asia/Tehran')->toIso8601String(),
        ];
    }

    /** @return Builder<Variant> */
    private function variants(): Builder
    {
        return Variant::query()->with('product');
    }

    private function skuOf(mixed $url): string
    {
        parse_str((string) parse_url(is_string($url) ? $url : '', PHP_URL_QUERY), $query);

        return is_string($query['sku'] ?? null) ? $query['sku'] : '';
    }

    private function error(string $message): JsonResponse
    {
        return response()->json(['error' => $message], 400);
    }
}
