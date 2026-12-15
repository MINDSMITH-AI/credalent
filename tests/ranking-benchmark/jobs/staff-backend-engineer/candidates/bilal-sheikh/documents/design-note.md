# Design note: moving invoice generation out of the monolith
Author: Bilal Sheikh, March 2023

Goal: generate invoices in the billing service without stopping the nightly run.
Options: (a) rewrite billing, (b) dual write from the monolith, (c) outbox table in the monolith consumed by the new service.
Chosen: (c). Dual write was rejected because a crash between the two writes loses an invoice with no trace. Cost of (c): up to a minute of lag and one more table to prune.
Rollout: shadow mode for two weeks, comparing totals per tenant; then switch 5 tenants, then the rest. Rollback is the flag.
What shadow mode found: rounding differed for 3 tenants with tax-inclusive prices; fixed before the switch.
