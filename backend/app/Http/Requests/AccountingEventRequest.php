<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

final class AccountingEventRequest extends FormRequest
{
    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return [
            'type' => ['required', 'in:invoice.created,invoice.returned,stock.counted,price.changed,heartbeat'],
            'event_id' => ['exclude_if:type,heartbeat', 'required', 'string', 'max:80'],
            'sequence' => ['exclude_if:type,heartbeat', 'required', 'integer', 'min:1'],
            'reference' => ['exclude_if:type,heartbeat', 'required', 'string', 'max:80'],
            'external_ref' => ['nullable', 'string', 'max:20'],
            'items' => ['exclude_if:type,heartbeat', 'required', 'array', 'min:1', 'max:500'],
            'items.*.code' => ['required', 'string', 'max:40'],
            'items.*.quantity' => ['required_if:type,invoice.created', 'required_if:type,invoice.returned', 'integer', 'min:1'],
            'items.*.on_hand' => ['required_if:type,stock.counted', 'integer', 'between:-100000,1000000'],
            'items.*.price' => ['required_if:type,price.changed', 'integer', 'min:1'],
        ];
    }
}
