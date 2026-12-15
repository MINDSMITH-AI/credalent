#[test]
fn stale_writer_is_refused_after_failover() {
    let (old, new) = sim.failover_while_paused();
    assert!(matches!(old.commit(job()), Err(Error::StaleEpoch)));
    assert!(new.commit(job()).is_ok());
}
