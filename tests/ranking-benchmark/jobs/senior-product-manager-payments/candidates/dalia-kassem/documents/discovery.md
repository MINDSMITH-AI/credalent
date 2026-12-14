# Retries: what merchants actually want
Dalia Kassem, 2023
Sources: 22 merchant interviews, 3 operations shadowing days, decline data by issuer.
Heard: merchants said "retry more". Data: retries after hard declines were 30% of attempts and recovered nothing, and two issuers had flagged us.
Decision: retry less but at better times; show the merchant why a payment was not retried. Rejected: merchant-configurable retry counts (support cost, scheme penalties).
Targets agreed with engineering and design before build: recovery 11% to 20% in one quarter; issuer flags to zero; checkout latency unchanged.
Result: 27% after two quarters (19% at the end of the first, so we missed the target date by one point). Flags zero.
