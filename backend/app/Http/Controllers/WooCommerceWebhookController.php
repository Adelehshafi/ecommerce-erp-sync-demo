<?php

namespace App\Http\Controllers;

use App\Services\SiteInbox;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class WooCommerceWebhookController extends Controller
{
    public function __invoke(Request $request, SiteInbox $inbox): JsonResponse
    {
        if (! str_starts_with((string) $request->header('X-WC-Webhook-Topic'), 'order.')) {
            return response()->json(['outcome' => 'ignored']);
        }

        return response()->json(['outcome' => $inbox->receive($request->json()->all())]);
    }
}
