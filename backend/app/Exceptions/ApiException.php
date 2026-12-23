<?php

namespace App\Exceptions;

use App\Models\PriceHold;
use App\Models\Variant;
use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * A business rule said no. Clients react to `code`; the message is for people.
 */
final class ApiException extends RuntimeException
{
    /** @param array<string, mixed> $context */
    private function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $status,
        public readonly array $context = [],
    ) {
        parent::__construct($message);
    }

    public static function outOfStock(Variant $variant): self
    {
        return new self('OUT_OF_STOCK', __(':item, sold out a moment ago.', ['item' => $variant->title()]), 409, [
            'sku' => $variant->sku,
            'available' => $variant->refresh()->available(),
            'other_sizes' => $variant->otherSizes(),
        ]);
    }

    public static function totalChanged(int $total): self
    {
        return new self('TOTAL_CHANGED', __('The price has changed. Please review the new total and confirm again.'), 409, ['current_total' => $total]);
    }

    public static function idempotencyMismatch(): self
    {
        return new self('IDEMPOTENCY_KEY_REUSED', __('This key has already been used for another order.'), 422);
    }

    public static function priceHeld(PriceHold $hold): self
    {
        return new self('PRICE_HELD', $hold->risk->message(), 422, [
            'hold_id' => $hold->id,
            'risk' => $hold->risk->value,
            'current_price' => $hold->current_price,
            'proposed_price' => $hold->proposed_price,
        ]);
    }

    public static function alreadyInvoiced(): self
    {
        return new self('ALREADY_INVOICED', __('This order has already been invoiced. Record a sales return in the accounting software instead.'), 409);
    }

    public static function invoiceInProgress(): self
    {
        return new self('INVOICE_IN_PROGRESS', __('This order is being invoiced right now. Please try again in a few seconds.'), 409);
    }

    public static function alreadyDecided(): self
    {
        return new self('ALREADY_DECIDED', __('This price has already been approved or rejected.'), 409);
    }

    public function render(): JsonResponse
    {
        return response()->json(['code' => $this->errorCode, 'message' => $this->getMessage(), ...$this->context], $this->status);
    }

    /** An expected answer, not an incident: keep it out of the error log. */
    public function report(): bool
    {
        return true;
    }
}
