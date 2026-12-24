# ApexDrive

A vehicle rental system written in object-oriented Java, with a browser demo. It manages a fleet of cars, trucks and motorcycles, rents and returns them, records each transaction and rewards repeat customers with loyalty points.

[Open the browser demo](https://mazonia.github.io/vehicle-rental-system/)

![ApexDrive browser demo](.github/readme/screenshot.webp)

## What it shows

- An abstract `Vehicle` class with `Car`, `Truck` and `Motorcycle` subclasses, each with its own daily rate.
- A `Rentable` interface and custom exceptions such as `VehicleNotAvailableException`.
- `RentalTransaction` built with the builder pattern; each one gets a unique ID.
- A loyalty scheme: 10 points per rental day; Silver from 500 points (10% off) and Gold from 1,000 points (15% off).
- `RentalAgency`, which ties it together and prints a fleet report.
- JUnit 5 tests for the rental rules.

The browser demo (`index.html`) is a separate front end for trying bookings and price estimates. It runs on its own and does not call the Java code.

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

## Project layout

```
src/main/java/com/rental/   Domain classes and RentalAgency (entry point)
src/test/java/com/rental/   JUnit 5 tests
index.html                  Browser demo
pom.xml                     Maven build
```

## Licence

MIT. See [LICENSE](LICENSE).
