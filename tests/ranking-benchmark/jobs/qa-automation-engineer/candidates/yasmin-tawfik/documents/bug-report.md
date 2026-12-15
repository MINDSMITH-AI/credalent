# Booking confirmed for a slot the clinic had closed
Steps: open slot list, clinic closes the day, book the cached slot. Confirmation sent. Expected: refused. Fixed with a server check.

# Reminder sent at 3 a.m. for users abroad
Reminder time used server time zone. Fixed.
