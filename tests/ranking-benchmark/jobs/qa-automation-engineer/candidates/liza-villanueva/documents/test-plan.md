# Booking release 7.3 test plan
Risk ranking: (1) price shown differs from price charged, (2) lost booking after payment, (3) layout.
Automated gate covers 1 and 2. Exploratory session, 2 hours, on currency switching.
Not testing: loyalty page (frozen, no traffic change), localisation text (reviewed by translators, cosmetic), load (no capacity change; last load test March).
If the payment provider sandbox is down we do not release payment changes; other changes may go.
