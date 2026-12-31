# ApexDrive

A vehicle rental system written in object-oriented Java, with a browser demo. The demo lets you walk round each vehicle in a rooftop car park, book it for real dates, mark its scratches on the bodywork before you take the keys, and run the fleet from an admin.

[Open the browser demo](https://mazonia.github.io/vehicle-rental-system/)

![Booking a Volvo S90 in the ApexDrive demo](.github/readme/screenshot.webp)

## The Java program

- An abstract `Vehicle` class with `Car`, `Truck` and `Motorcycle` subclasses, each with its own daily rate.
- A `Rentable` interface and custom exceptions such as `VehicleNotAvailableException`.
- `RentalTransaction` built with the builder pattern; each one gets a unique ID.
- A loyalty scheme: 10 points per rental day; Silver from 500 points (10% off) and Gold from 1,000 points (15% off).
- `RentalAgency`, which ties it together and prints a fleet report.
- JUnit 5 tests for the rental rules.

## The browser demo

![Marking scratches on a Honda Civic](.github/readme/condition-sheet.webp)

- Nine vehicles to walk round by dragging, with the arrow keys or with the side buttons. Their length, seats and price are painted on the concrete.
- The rest of the fleet is parked across the lane. A bay is empty when its vehicle is out on the chosen dates, and pressing a parked vehicle brings it over. Phones leave this row out to save data.
- "Sit inside" moves the viewer to the driver's seat, where dragging turns the head.
- One of them, a yellow Opel Rekord, is a scan of a real car made from a film: worn seats, flaking roof paint and all.
- Photographs of real vehicles of the same model or kind, each with its author and licence. A scanned vehicle shows dated close-ups of itself.
- Two vehicles side by side in neighbouring bays, with their facts and the price for the same dates.
- Prices follow the Java rules: 10% off a car after seven days, one $50 charge for a truck, then the Silver or Gold discount.
- A booking cannot overlap another one. A three-week calendar shows what is free.
- The condition sheet keeps the marks that were there before the rental apart from new ones.
- The admin hands vehicles over, takes them back, adds vehicles and customers and changes day rates. It also shows how many days each vehicle was out in the last 90 days and what it brought in.
- Every rental has an agreement that prints on one A4 page: the price, the vehicle from every side with its marks numbered, and room for readings, notes and signatures.

![The view from the driver's seat of the Volvo S90](.github/readme/driver-seat.webp)

![A printed rental agreement](.github/readme/agreement.webp)

The demo runs on its own and does not call the Java code. Its data is made up and stays in the visitor's browser, so it has no accounts, and the public page has no server behind it. Where 3D graphics are missing or data saving is on, it shows still pictures instead.

## The admin

![The list of vehicles in the admin](.github/readme/admin.webp)

The admin has four parts: Today, Vehicles, Customers and Report. To put a vehicle of your own on the page:

1. Under Vehicles, press "Add a vehicle" and fill in its name, price and a few facts.
2. Record a film while walking once round it, take at least eight pictures, or upload what you have. The camera opens in the page.
3. Add close-ups of the seats and any damage if you like, and press "Put it on the site".

Visitors can then drag their way round the real vehicle and see the date it was filmed. On the public page the vehicle and its film stay in your own browser.

To share films with other people in the shop, and to have 3D models made from them, run it on a Windows computer: open `Start admin.cmd`. A phone on the same Wi-Fi joins by pointing its camera at a code. [scan/README.md](scan/README.md) has the details.

## Run it

Requirements: Java 11 or newer. Maven 3 to build and test.

With Maven:

```bash
mvn clean test       # run the tests
mvn clean package    # build target/vehicle-rental-system-*.jar
java -jar target/vehicle-rental-system-*.jar
```

Without Maven:

```bash
javac -d out src/main/java/com/rental/*.java
java -cp out com.rental.RentalAgency
```

The program adds three vehicles, rents one, adds loyalty points, returns it and prints the fleet report after each step.

## Change the demo

The pages are built from `web/` with Node 20 or newer. The built files are committed, because GitHub Pages serves the repository as it is.

```bash
cd web
npm ci
npm test         # price, date and storage rules
npm run build    # writes ../index.html and ../assets/app.*
```

## Project layout

```
src/main/java/com/rental/   Domain classes and RentalAgency (entry point)
src/test/java/com/rental/   JUnit 5 tests
web/                        Source, build script and tests of the browser demo
scan/                       Serves the demo with a shared admin, and makes 3D models from films
Start admin.cmd             Opens that on Windows
index.html, assets/         Browser demo as built
pom.xml                     Maven build
```

## Licence

The code is MIT. See [LICENSE](LICENSE). The vehicle models, the scan, photographs and typeface in `assets/` have their own licences, listed in [assets/CREDITS.md](assets/CREDITS.md).
