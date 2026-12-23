<?php

namespace App\Http\Requests;

use App\Support\Digits;
use Illuminate\Foundation\Http\FormRequest;

final class PlaceOrderRequest extends FormRequest
{
    protected function prepareForValidation(): void
    {
        $this->merge(['idempotency_key' => $this->header('Idempotency-Key')]);

        if (is_string($this->input('customer.phone'))) {
            $phone = preg_replace('/[\s()-]/', '', Digits::toLatin($this->input('customer.phone')));
            $this->merge(['customer' => [...$this->array('customer'), 'phone' => $phone]]);
        }
    }

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return [
            'idempotency_key' => ['required', 'string', 'max:80'],
            'items' => ['required', 'array', 'min:1', 'max:50'],
            'items.*.sku' => ['required', 'string', 'distinct', 'exists:variants,sku'],
            'items.*.quantity' => ['required', 'integer', 'between:1,20'],
            'customer.name' => ['required', 'string', 'max:120'],
            'customer.phone' => ['required', 'regex:/^(09\d{9}|\+[1-9]\d{7,14})$/'],
            'customer.address' => ['nullable', 'string', 'max:250'],
            // What the customer saw. If a price has changed since then, we ask again.
            'expected_total' => ['required', 'integer', 'min:1'],
        ];
    }

    /** @return array<string, string> */
    public function messages(): array
    {
        return [
            'idempotency_key.required' => __('The Idempotency-Key header is required.'),
            'customer.phone.regex' => __('Enter a mobile number with its country code, such as +1 202 555 0123.'),
            'items.*.sku.exists' => __('Item not found.'),
        ];
    }
}
