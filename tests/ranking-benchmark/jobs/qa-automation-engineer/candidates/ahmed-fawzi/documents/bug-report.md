# BUG-2231: coupon applied twice with fast double tap
Steps: add coupon, tap Apply twice within a second on a slow network. Total shows double discount; order is charged the lower amount.
Impact: revenue loss. Fixed in 41.2 with a server check.
