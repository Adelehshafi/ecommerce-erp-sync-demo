# Store, Website, Accounting, and Torob Stock Sync

**English** | [فارسی](README.fa.md)

OmniSync keeps one stock count in step across a physical store, its website, the store's accounting software, and a price comparison site, so the shop never sells a pair of shoes it no longer has.

The connectors are written for the Iranian market: Holoo and Sepidar are widely used accounting programs there, and Torob is a price comparison site. The same design works with any accounting software and marketplace that offer an API.

**[View the live demo](https://adelehshafi.github.io/ecommerce-erp-sync-demo/)**

![One shoe in the store, on the website, and on Torob](docs/board.jpg)

> The store, customers, and competitor prices are made up. The live demo runs on static hosting without PHP, so the same rules are simulated in the browser. The Laravel code is in the `backend` folder. This demo has not been connected to a real Holoo, Sepidar, WooCommerce, or Torob account and has no official affiliation with any of them.

## Where to start

1. Press **Record an in-store sale** and watch the stock change on the website and Torob.
2. Turn off the store's internet and buy from the website. The message waits in the queue and goes out when the connection returns.
3. Open **Web service simulator, queue, and error log** and run one of the eight scenarios.
4. The **Code before and after** tab compares the usual code with this project's code for four common failures. The code is read from the real files in the `backend` folder.
5. Under **Orders and invoices**, create an order and print its invoice or shipping label.

![The scenario with two customers and one last pair](docs/console.jpg)

![The usual code next to this project's code](docs/code.jpg)

## Failures, fixes, and tests

| Failure | Fix | Test |
|---|---|---|
| The last pair is sold twice | Checking and reducing the stock is a single database statement | [ConcurrencyTest](backend/tests/Feature/ConcurrencyTest.php), with 8 real PHP processes |
| An invoice is lost during a store outage | The message is saved in the same transaction as the order and sent again after 2 minutes, after 5 minutes, and then every 15 minutes, for up to 48 hours | [OutboxTest](backend/tests/Feature/OutboxTest.php) |
| Holoo's answer is lost, and the invoice is booked twice | Before sending again, the service looks for the invoice in the accounting software | [AccountingSoftwareTest](backend/tests/Feature/AccountingSoftwareTest.php) |
| One sale reduces the stock three times | A unique event ID is saved before anything changes | [ShopEventsTest](backend/tests/Feature/ShopEventsTest.php) |
| An old stock count arrives late and brings a sold pair back | Sequence numbers for stock, counts, and prices | [ShopEventsTest](backend/tests/Feature/ShopEventsTest.php) |
| A zero is dropped from a price | A tenfold change, a change of more than 25%, or a price below the floor waits for the manager's approval | [PriceTest](backend/tests/Feature/PriceTest.php) |
| An invoice total is a rial or two short | Every amount is a whole number of rials, with no floating-point math | [MoneyTest](backend/tests/Unit/MoneyTest.php) |
| A forged request changes the stock | An HMAC signature that includes the time | [ShopEventsTest](backend/tests/Feature/ShopEventsTest.php) |

The "before" code was written for this demo and lives only in [tests/Legacy](backend/tests/Legacy), so the tests can prove that each failure really happens.

## Technical decisions

- **A message is not thrown away after three failures.** The store's computer is turned off at night. The message waits and goes out as soon as the store is heard from again.
- **When the store does not respond, the website holds back one pair of each size.** That pair may have just been sold in the store. If a conflict still happens, the order is marked "Short on stock," and no wrong invoice is issued.
- **A message names the item, not its stock.** The number is read when the message is sent, so an outdated number never reaches the website.
- **Holoo and Sepidar do not send webhooks.** The service asks them for changes every minute, or a small program next to the software sends signed events.
- **Torob does not provide competitor prices through its API.** That is why competitor prices are made up in this demo. The product feed follows [Torob's official documentation](https://github.com/torob/Torob-Sync) (version 3).
- **English is the default, and Persian is one click away.** English shows US dollars at a fixed sample rate and Gregorian dates; Persian shows tomans and Jalali dates. Amounts are always stored in rials, and the API's messages follow the `Accept-Language` header.
- **The page and Laravel share one contract.** [contracts/api.json](contracts/api.json) is generated from real Laravel responses, and the simulator is tested against it.

![Sample invoice](docs/invoice.jpg)

## Running it

The simulated page, without PHP:

```bash
cd frontend
npm install
npm run dev
```

The Laravel service (PHP 8.2 or later and Composer):

```bash
cd backend
composer run setup
php artisan serve
php artisan queue:work    # in a second terminal
php artisan schedule:work # in a third terminal
```

Tests:

```bash
cd backend && php artisan test
cd frontend && npm run check && npm run test:browser
```

## What this demo does not include

- A connection to real software. The drivers follow the Holoo and Sepidar documentation and are tested with made-up responses. For a real store, they must be tried with that store's version and license.
- Multiple warehouses, partial returns, shipping costs, and a payment gateway.
- Sending invoices to Iran's electronic tax system. Tax numbers follow the official format, but the invoices are samples and are not valid for tax purposes.

## Credits

- Photos from Pixabay: [white sneakers](https://pixabay.com/photos/sneakers-shoes-fitness-feet-sport-5408669/) and [tan sneakers](https://pixabay.com/photos/sneakers-shoes-fashion-fitness-5408644/) by WebTechExperts, [navy](https://pixabay.com/photos/hipster-ecommerce-shop-fashion-958805/) by WebDonut, [brown](https://pixabay.com/photos/shoes-brown-leather-fashion-2434210/) by rydv151, and [olive](https://pixabay.com/photos/shoes-footwear-leather-fashion-9041399/) by Gifennse. The backgrounds were evened out, and the text on the shoes was blurred.
- The [Vazirmatn](https://github.com/rastikerdar/vazirmatn) typeface is used under the [OFL](frontend/src/fonts/OFL.txt) license.
