<?php

namespace App\Accounting;

use RuntimeException;

/** The software understood the invoice and said no. A person has to correct something first. */
final class InvoiceRefused extends RuntimeException {}
