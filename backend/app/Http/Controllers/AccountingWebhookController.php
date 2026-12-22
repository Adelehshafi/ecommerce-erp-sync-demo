<?php

namespace App\Http\Controllers;

use App\Enums\Channel;
use App\Http\Requests\AccountingEventRequest;
use App\Services\ErpInbox;
use App\Services\ErpLink;
use App\Services\Outbox;
use Illuminate\Http\JsonResponse;

final class AccountingWebhookController extends Controller
{
    public function __invoke(AccountingEventRequest $request, ErpInbox $inbox, ErpLink $link, Outbox $outbox): JsonResponse
    {
        $link->seen();

        $result = $request->validated('type') === 'heartbeat'
            ? ['outcome' => 'alive']
            : $inbox->receive(config()->string('sync.accounting.driver'), $request->validated());

        // Hearing from the shop means its line is up, so waiting invoices can go now. They go
        // after this event, because it may say that their last pair was sold at the counter.
        $outbox->wake(Channel::Erp);

        // 200 for a repeated event too: an error would only make the sender try again.
        return response()->json($result, $result['outcome'] === 'applied' ? 202 : 200);
    }
}
