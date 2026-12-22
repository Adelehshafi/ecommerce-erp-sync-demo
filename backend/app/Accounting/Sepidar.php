<?php

namespace App\Accounting;

use App\Channels\ChannelUnavailable;
use App\Models\Order;
use App\Models\OrderItem;
use Closure;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/** Sepidar's web service, version 109 of the invoice model (www.sepidarsystem.com/api/sepidar). */
final class Sepidar implements AccountingSoftware
{
    public function createInvoice(Order $order): string
    {
        $amounts = $order->amounts();
        $none = array_fill_keys(['PriceInfoPercentDiscount', 'PriceInfoPriceDiscount', 'PriceInfoDiscountRate', 'AggregateAmountPercentDiscount', 'AggregateAmountPriceDiscount', 'AggregateAmountDiscountRate', 'CustomerDiscount', 'CustomerDiscountRate', 'Duty', 'Addition'], 0);

        $response = $this->call(fn (PendingRequest $http) => $http->post('/Invoices', [
            // Sepidar's own guard against recording the same invoice twice.
            'GUID' => $order->uuid,
            'CustomerRef' => $this->id('customer'),
            'CurrencyRef' => $this->id('currency'),
            'SaleTypeRef' => $this->id('sale_type'),
            'Date' => $order->created_at->format('Y-m-d'),
            'Price' => $amounts['gross'],
            'Discount' => $amounts['discount'],
            'Tax' => $amounts['vat'],
            'Duty' => 0,
            'Addition' => 0,
            'DiscountOnCustomer' => 0,
            'Description' => $order->number,
            'Items' => $order->items->values()->map(fn (OrderItem $item, int $row): array => [
                ...$none,
                'RowID' => $row + 1,
                'ItemRef' => (int) $item->variant->erp_code,
                'StockRef' => $this->id('stock'),
                'Quantity' => $item->quantity,
                'Fee' => $item->unit_price,
                'Price' => $amounts['lines'][$row]['gross'],
                'Discount' => $item->discount,
                'Tax' => $amounts['lines'][$row]['vat'],
            ])->all(),
        ]));

        return $response->successful() ? (string) $response->json('Number') : throw new InvoiceRefused($response->json('Message') ?? "HTTP {$response->status()}");
    }

    public function findInvoice(Order $order): ?string
    {
        $day = $order->created_at->format('Y-m-d');
        $number = $this->call(fn (PendingRequest $http) => $http->get('/Invoices/BasedOnDate', ['fromDate' => $day, 'toDate' => $day]))
            ->collect()->firstWhere('Description', $order->number)['Number'] ?? null;

        return $number === null ? null : (string) $number;
    }

    public function items(): array
    {
        $prices = $this->call(fn (PendingRequest $http) => $http->get('/PriceNoteItems'))->collect()->where('SaleTypeRef', $this->id('sale_type'))->pluck('Fee', 'ItemRef');

        return $this->call(fn (PendingRequest $http) => $http->get('/Items'))->collect()
            ->map(fn (array $row): array => ['code' => (string) $row['ItemID'], 'on_hand' => (int) $row['TotalInventory'], ...($prices->has($row['ItemID']) ? ['price' => (int) $prices[$row['ItemID']]] : [])])->values()->all();
    }

    /** @param Closure(PendingRequest): Response $send */
    private function call(Closure $send): Response
    {
        // The device is registered once; its codes are then valid for every request.
        return ChannelUnavailable::check(fn () => $send(Http::baseUrl(config()->string('sync.accounting.sepidar.url'))
            ->withToken(config()->string('sync.accounting.sepidar.token'))
            ->withHeaders([
                'GenerationVersion' => '109',
                'IntegrationID' => config('sync.accounting.sepidar.integration_id'),
                'ArbitraryCode' => config('sync.accounting.sepidar.arbitrary_code'),
                'EncArbitraryCode' => config('sync.accounting.sepidar.enc_arbitrary_code'),
            ])->acceptJson()->connectTimeout(5)->timeout(20)));
    }

    private function id(string $key): int
    {
        return config()->integer("sync.accounting.sepidar.{$key}");
    }
}
