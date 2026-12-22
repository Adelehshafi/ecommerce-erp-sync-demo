<?php

namespace App\Channels;

use App\Accounting\AccountingSoftware;
use App\Accounting\InvoiceRefused;
use App\Enums\OrderStatus;
use App\Models\Order;
use App\Services\ErpLink;
use App\Services\OrderService;
use Illuminate\Support\Collection;

/** Sends online orders to the accounting software as sales invoices. */
final class AccountingGateway implements Gateway
{
    public function __construct(
        private readonly AccountingSoftware $software,
        private readonly OrderService $orders,
        private readonly ErpLink $link,
    ) {}

    public function deliver(Collection $messages): array
    {
        $refused = [];

        foreach (Order::query()->with('items.variant')->whereIn('number', $messages->pluck('subject'))->where('status', OrderStatus::Reserved)->get() as $order) {
            try {
                $this->orders->confirmInvoice($order, $this->invoice($order));
            } catch (InvoiceRefused $e) {
                $refused[$order->number] = $e->getMessage();
            }
        }

        $this->link->seen();

        return $refused;
    }

    private function invoice(Order $order): string
    {
        $askedBefore = $order->invoice_requested_at !== null;

        // Saved before sending. If the answer is lost, the next attempt must first look
        // whether the invoice is already in the books, or the customer is billed twice.
        $order->update(['invoice_requested_at' => now()]);

        return ($askedBefore ? $this->software->findInvoice($order) : null) ?? $this->software->createInvoice($order);
    }
}
