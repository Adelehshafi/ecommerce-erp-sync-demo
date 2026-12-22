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
        return new self('OUT_OF_STOCK', "«{$variant->title()}» چند لحظه پیش تمام شد.", 409, [
            'sku' => $variant->sku,
            'available' => $variant->refresh()->available(),
            'other_sizes' => $variant->otherSizes(),
        ]);
    }

    public static function totalChanged(int $total): self
    {
        return new self('TOTAL_CHANGED', 'قیمت عوض شده است. لطفاً مبلغ جدید را ببینید و دوباره تأیید کنید.', 409, ['current_total' => $total]);
    }

    public static function idempotencyMismatch(): self
    {
        return new self('IDEMPOTENCY_KEY_REUSED', 'این شناسه قبلاً برای سفارش دیگری استفاده شده است.', 422);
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
        return new self('ALREADY_INVOICED', 'فاکتور این سفارش صادر شده است. باید در نرم‌افزار حسابداری «برگشت از فروش» ثبت شود.', 409);
    }

    public static function invoiceInProgress(): self
    {
        return new self('INVOICE_IN_PROGRESS', 'فاکتور این سفارش همین الان در حال ثبت است. چند ثانیهٔ دیگر دوباره امتحان کنید.', 409);
    }

    public static function alreadyDecided(): self
    {
        return new self('ALREADY_DECIDED', 'دربارهٔ این قیمت قبلاً تصمیم گرفته شده است.', 409);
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
