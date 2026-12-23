<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Messages are in the language the caller asks for: English or Persian. APP_LOCALE decides when it asks for neither. */
class SetLocale
{
    public function handle(Request $request, Closure $next): Response
    {
        $languages = array_values(array_unique([config()->string('app.locale'), 'en', 'fa']));
        app()->setLocale($request->getPreferredLanguage($languages) ?? $languages[0]);

        return $next($request);
    }
}
