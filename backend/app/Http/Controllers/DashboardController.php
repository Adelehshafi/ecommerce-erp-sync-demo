<?php

namespace App\Http\Controllers;

use App\Enums\MessageStatus;
use App\Models\ChannelListing;
use App\Models\Order;
use App\Models\OutboxMessage;
use App\Models\PriceHold;
use App\Models\UnmappedCode;
use App\Models\Variant;
use App\Services\ErpLink;
use App\Services\Outbox;
use App\Services\Reconciler;
use Illuminate\Http\JsonResponse;

final class DashboardController extends Controller
{
    public function show(ErpLink $link): JsonResponse
    {
        $queued = OutboxMessage::query()->whereIn('status', [MessageStatus::Pending, MessageStatus::Sending])->get()->groupBy('subject');

        return response()->json([
            'accounting' => ['driver' => config('sync.accounting.driver'), 'online' => ! $link->isDown(), 'last_seen_at' => $link->lastSeen()?->toIso8601String()],
            'variants' => Variant::query()->with(['product', 'listings'])->orderBy('id')->get()->map(fn (Variant $variant): array => [
                'sku' => $variant->sku, 'erp_code' => $variant->erp_code, 'title' => $variant->product->title, 'color' => $variant->color, 'size' => $variant->size, 'image' => $variant->image,
                'on_hand' => $variant->on_hand, 'reserved' => $variant->reserved, 'held_back' => $variant->heldBack(), 'available' => $variant->available(),
                'price' => $variant->price, 'final_price' => $variant->finalPrice(), 'floor_price' => $variant->floorPrice(),
                'channels' => $variant->listings->mapWithKeys(fn (ChannelListing $listing): array => [$listing->channel->value => [
                    'stock' => $listing->stock, 'price' => $listing->price, 'synced_at' => $listing->synced_at?->toIso8601String(),
                    'state' => match (true) {
                        $queued->get($variant->sku)?->contains('channel', $listing->channel) ?? false => 'queued',
                        $listing->shows($variant) => 'synced',
                        default => 'mismatch',
                    },
                ]]),
            ]),
            'orders' => Order::query()->latest('id')->limit(20)->get(['number', 'customer_name', 'status', 'total', 'erp_invoice', 'created_at']),
            'messages' => OutboxMessage::query()->latest('id')->limit(30)->get(['id', 'channel', 'subject', 'status', 'attempts', 'next_attempt_at', 'last_error']),
            'price_holds' => PriceHold::query()->with('variant:id,sku')->where('status', 'waiting')->get()
                ->map(fn (PriceHold $hold): array => ['id' => $hold->id, 'sku' => $hold->variant->sku, 'current_price' => $hold->current_price, 'proposed_price' => $hold->proposed_price, 'risk' => $hold->risk->value]),
            'unmapped_codes' => UnmappedCode::query()->get(['code', 'seen']),
        ]);
    }

    public function repair(Reconciler $reconciler): JsonResponse
    {
        return response()->json(['queued' => $reconciler->repair()], 202);
    }

    public function retry(OutboxMessage $message, Outbox $outbox): JsonResponse
    {
        abort_unless(in_array($message->status, [MessageStatus::Dead, MessageStatus::Pending], true), 409);
        $outbox->revive($message);

        return response()->json(['id' => $message->id, 'status' => $message->refresh()->status], 202);
    }
}
