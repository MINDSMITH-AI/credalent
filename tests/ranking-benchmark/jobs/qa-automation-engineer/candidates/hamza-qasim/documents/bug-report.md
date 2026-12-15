# Fare charged twice when the driver app retries "end trip"
Found with a fault test that drops the first response. The second call created a second charge. Fixed with an idempotency key. 17 real trips had been affected the month before; finance refunded them.
