@given(transactions())
def test_every_transaction_balances_per_currency(tx):
    assert all(total == 0 for total in sums_by_currency(tx).values())

def test_concurrent_sweeps_never_lose_an_entry(db):
    post_many(db, 1000)
    run_in_parallel(sweep, sweep)
    assert balance(db) == expected(1000)
