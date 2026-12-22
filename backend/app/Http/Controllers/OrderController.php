<?php

namespace App\Http\Controllers;

use App\Http\Requests\PlaceOrderRequest;
use App\Models\Order;
use App\Models\OrderItem;
use App\Services\OrderService;
use App\Support\TaxNumber;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Arr;

final class OrderController extends Controller
{
    public function __construct(private readonly OrderService $orders) {}

    public function store(PlaceOrderRequest $request): JsonResponse
    {
        $order = $this->orders->place(Arr::except($request->validated(), 'idempotency_key'), $request->validated('idempotency_key'));

        return response()->json($this->summary($order), $order->wasRecentlyCreated ? 201 : 200);
    }

    public function cancel(Order $order): JsonResponse
    {
        $this->orders->cancel($order);

        return response()->json($this->summary($order->refresh()));
    }

    public function invoice(Order $order): JsonResponse
    {
        $order->load('items.variant.product');
        $amounts = $order->amounts();

        return response()->json([
            ...$this->summary($order),
            'tax_number' => TaxNumber::make(config()->string('sync.seller.tax_memory_id'), $order->created_at, $order->id),
            'issued_at' => $order->created_at->toIso8601String(),
            'erp_invoice' => $order->erp_invoice,
            'seller' => config()->string('sync.seller.name'),
            'customer' => ['name' => $order->customer_name, 'phone' => $order->customer_phone, 'address' => $order->customer_address],
            'vat_percent' => config()->integer('sync.vat_percent'),
            'lines' => $order->items->values()->map(fn (OrderItem $item, int $row): array => [
                'sku' => $item->variant->sku, 'title' => $item->variant->title(),
                'quantity' => $item->quantity, 'unit_price' => $item->unit_price, ...$amounts['lines'][$row],
            ]),
            'totals' => Arr::except($amounts, 'lines'),
        ]);
    }

    /** @return array{number: string, status: string, total: int} */
    private function summary(Order $order): array
    {
        return ['number' => $order->number, 'status' => $order->status->value, 'total' => $order->total];
    }
}
