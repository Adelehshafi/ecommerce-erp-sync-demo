<?php

namespace App\Accounting;

use App\Channels\ChannelUnavailable;
use App\Models\Order;
use App\Models\OrderItem;
use Closure;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Holoo's local web service. Field names follow the vendor's guide
 * (docs/WebService-Guide.pdf in github.com/zoghal/HolooWebService).
 */
final class Holoo implements AccountingSoftware
{
    private const SALE = '1';

    public function createInvoice(Order $order): string
    {
        $amounts = $order->amounts();

        $response = $this->call(fn (PendingRequest $http) => $http->post('/Invoice/Invoice', ['invoiceinfo' => [[
            'id' => (string) $order->id,
            'Type' => self::SALE,
            'customererpcode' => $this->config('customer'),
            'date' => $order->created_at->format('Y-m-d'),
            'time' => $order->created_at->format('H:i:s'),
            // Error 36: the payment has to equal the invoice total to the last Rial.
            'Bank' => $amounts['total'],
            'BankSarfasl' => $this->config('bank_account'),
            'Discount' => $amounts['discount'],
            'detailinfo' => $order->items->map(fn (OrderItem $item): array => [
                'id' => (string) $item->id,
                'ProductErpCode' => $item->variant->erp_code,
                'few' => $item->quantity,
                'price' => $item->unit_price,
                'levy' => config()->integer('sync.vat_percent'),
                'scot' => 0,
                'Comment' => $order->number,
            ])->values()->all(),
        ]]]));

        return $response->json('Success.ReturnParam1') ?? throw new InvoiceRefused($response->json('Failure.Error') ?? $response->json('Error') ?? __('Holoo did not book the invoice.'));
    }

    /** Holoo has no idempotency key, so our own date, time and total have to identify the invoice. */
    public function findInvoice(Order $order): ?string
    {
        $day = $order->created_at->format('Y-m-d');
        $amounts = $order->amounts();
        $invoices = $this->call(fn (PendingRequest $http) => $http->get('/Invoice', ['type' => self::SALE, 'date.from' => $day, 'date.to' => $day]))->collect('invoice');

        return $invoices->first(fn (array $row): bool => $row['Time'] === $order->created_at->format('H:i:s')
            && $row['CustomerErpCode'] === $this->config('customer')
            && in_array((int) round((float) $row['SumPrice']), [$amounts['gross'], $amounts['net'], $amounts['total']], true))['Code'] ?? null;
    }

    public function items(): array
    {
        return $this->call(fn (PendingRequest $http) => $http->get('/Product', ['date.from' => now()->subDay()->format('Y-m-d')]))->collect('product')
            ->map(fn (array $row): array => ['code' => (string) $row['ErpCode'], 'on_hand' => (int) $row['Few'], 'price' => (int) $row['SellPrice']])->values()->all();
    }

    /** @param Closure(PendingRequest): Response $send */
    private function call(Closure $send): Response
    {
        return ChannelUnavailable::check(function () use ($send): Response {
            $response = $send($this->client()->withHeader('Authorization', $this->token()));

            if ($response->status() === 401) {
                Cache::forget('holoo:token');
                $response = $send($this->client()->withHeader('Authorization', $this->token()));
            }

            return $response;
        });
    }

    private function token(): string
    {
        return Cache::remember('holoo:token', 3600, fn (): string => $this->client()->post('/Login', ['userinfo' => [
            'username' => $this->config('username'), 'userpass' => base64_encode($this->config('password')), 'dbname' => $this->config('database'),
        ]])->json('Login.Token') ?? throw new ChannelUnavailable(__('Holoo’s web service refused the login.')));
    }

    private function client(): PendingRequest
    {
        return Http::baseUrl($this->config('url'))->acceptJson()->connectTimeout(5)->timeout(20);
    }

    private function config(string $key): string
    {
        return config()->string("sync.accounting.holoo.{$key}");
    }
}
