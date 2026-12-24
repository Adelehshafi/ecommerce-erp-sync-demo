# OmniSync Pro

One stock count shared by a physical store, its website, its accounting software, and a price comparison site.

**[Open the live demo](https://adelehshafi.github.io/ecommerce-erp-sync-demo/)** · [Persian version](https://adelehshafi.github.io/ecommerce-erp-sync-demo/?lang=fa) · [Persian README](README.fa.md)

> **Status:** Client-side interactive demo. No live backend or payments connected. This repository also contains the Laravel service and its tests, which you can run locally.

![One shoe in the store, on the website, and on Google Shopping](docs/board.jpg)

## The business problem

A shop sells its last pair at the counter while someone else pays for it online. The internet drops, a message arrives twice, and each system now shows a different number. The result is a cancelled order and an unhappy customer.

## Try it in 60 seconds

1. Press **Record an in-store sale** and watch the website and marketplace update.
2. Turn off the store's internet and buy from the website. The message waits in the queue until the connection returns.
3. Open **System & Security Inspector** at the bottom of the page and run one of the ten scenarios, including a `429` with a countdown and a blocked bot (`403`).
4. Under **Prices and Google Shopping**, drop a zero from a price. The change is held for approval with `422`.
5. Under **Orders and invoices**, create an order and print its invoice with a QR code.
6. Switch between English and Persian with **EN | FA**, or press Ctrl+K (⌘K on a Mac) for every command. English uses US dollars and US software names. Persian uses tomans and the Iranian market.

## Architecture and edge cases

| Problem or failure | How the demo handles it | Production pattern |
| --- | --- | --- |
| One sale is reported three times | A unique event ID lets it count once | Event ID saved in the same transaction as the stock change ([test](backend/tests/Feature/ShopEventsTest.php)) |
| An old stock count arrives late | Sequence numbers reject it | Ordered updates for each item ([test](backend/tests/Feature/ShopEventsTest.php)) |
| The store goes offline | Messages wait and are sent on return | Durable queue that does not give up after a few tries |
| A zero is dropped from a price | Large changes wait for a manager | Approval limits on the server ([test](backend/tests/Feature/PriceTest.php)) |
| A forged request changes stock | The Laravel service checks a signature that includes the time | HMAC-signed webhooks with key rotation ([test](backend/tests/Feature/ShopEventsTest.php)) |

## Flow

```text
Store sale ----+
               |
Website order -+--> Event ID check --> One stock count --> Outgoing queue
                          |                                  |       |
                     already seen                            v       v
                          |                              Website  Marketplace
                          v                                  |       |
                       ignored                               +-------+
                                                      retry after an outage
```

## Security, accessibility, and scope

| In this browser demo | Added by a production backend |
| --- | --- |
| The page simulates the Laravel service using the same API contract | A deployed service with a database and queue workers |
| Stores, customers, and competitor prices are made up | Real connectors, tested with each store's software version |
| Invoices are samples and are not valid for tax | Electronic tax submission and legal review |
| No payment gateway is connected | Payments verified on the server, plus sign-in and secret storage |

The English page shows QuickBooks, NetSuite, Square, and Google Shopping as sample names. The connectors in `backend/` follow the Holoo, Sepidar, and Torob documentation and are tested with made-up responses. They have not been connected to real accounts, and there is no affiliation with these companies.

## Local preview

1. Download the repository and open `index.html` in a browser. No build step is required.
2. To host it, publish the repository with GitHub Pages.

To run the Laravel service (PHP 8.2 or later and Composer):

```bash
cd backend
composer run setup
php artisan serve
php artisan queue:work     # second terminal
php artisan schedule:work  # third terminal
php artisan test           # tests
```

For the front end, run `npm install` and `npm run dev` inside `frontend/`.

## Credits

- Photos from Pixabay: [white sneakers](https://pixabay.com/photos/sneakers-shoes-fitness-feet-sport-5408669/) and [tan sneakers](https://pixabay.com/photos/sneakers-shoes-fashion-fitness-5408644/) by WebTechExperts, [navy](https://pixabay.com/photos/hipster-ecommerce-shop-fashion-958805/) by WebDonut, [brown](https://pixabay.com/photos/shoes-brown-leather-fashion-2434210/) by rydv151, and [olive](https://pixabay.com/photos/shoes-footwear-leather-fashion-9041399/) by Gifennse. The backgrounds were evened out, and the text on the shoes was blurred.
- The [Vazirmatn](https://github.com/rastikerdar/vazirmatn) typeface is used under the [OFL](frontend/src/fonts/OFL.txt) license, and so are Plus Jakarta Sans and JetBrains Mono.

## Related demos and contact

[Meridian Wholesale](https://adelehshafi.github.io/meridian-wholesale/) covers B2B ordering. [Villa Booking](https://adelehshafi.github.io/villa-booking-demo/) covers booking conflicts, also with a Laravel back end.

To discuss a similar project, see [github.com/Adelehshafi](https://github.com/Adelehshafi).

## License

The code is available under the [MIT License](LICENSE). Photos and fonts keep their own licenses.
