def test_hard_decline_is_never_retried():
    assert next_attempt(failure(code="stolen_card")) is None

def test_same_attempt_reuses_idempotency_key():
    assert key("P1", "2024-03", 2) == key("P1", "2024-03", 2)
