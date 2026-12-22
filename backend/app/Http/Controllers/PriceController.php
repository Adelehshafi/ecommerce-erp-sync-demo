<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\PriceHold;
use App\Models\Variant;
use App\Services\PriceService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class PriceController extends Controller
{
    public function __construct(private readonly PriceService $prices) {}

    public function update(Request $request, Variant $variant): JsonResponse
    {
        $price = $request->validate(['price' => ['required', 'integer', 'min:1']])['price'];

        if ($hold = $this->prices->propose($variant, $price, 'panel')) {
            throw ApiException::priceHeld($hold);
        }

        return response()->json(['sku' => $variant->sku, 'price' => $variant->price, 'final_price' => $variant->finalPrice()], 202);
    }

    public function decide(Request $request, PriceHold $hold): JsonResponse
    {
        $this->prices->decide($hold, $request->validate(['approve' => ['required', 'boolean']])['approve']);

        return response()->json(['hold_id' => $hold->id, 'status' => $hold->refresh()->status]);
    }
}
