<?php

namespace App\Accounting;

use App\Channels\ChannelUnavailable;
use App\Models\Order;

interface AccountingSoftware
{
    /**
     * Records a sales invoice and returns its number.
     *
     * @throws InvoiceRefused|ChannelUnavailable
     */
    public function createInvoice(Order $order): string;

    /** Looks for the invoice of an order whose answer may have been lost. */
    public function findInvoice(Order $order): ?string;

    /**
     * Stock (pieces) and price (Rial, before VAT) as the books have them now.
     *
     * @return list<array{code: string, on_hand: int, price?: int}>
     */
    public function items(): array;
}
