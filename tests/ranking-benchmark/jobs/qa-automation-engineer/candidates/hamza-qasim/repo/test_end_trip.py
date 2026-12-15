def test_retry_after_lost_response_charges_once(client, faults):
    faults.drop_next_response()
    with pytest.raises(Timeout):
        client.end_trip(TRIP)
    client.end_trip(TRIP)
    assert len(charges_for(TRIP)) == 1
