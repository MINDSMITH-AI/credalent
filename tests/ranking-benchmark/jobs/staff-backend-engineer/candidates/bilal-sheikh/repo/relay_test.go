func TestCrashAfterPublishRepublishesSameID(t *testing.T) {
	r, q := newRelay(t, failMarkOnce())
	insert(t, "evt-1")
	r.Tick()
	r.Tick()
	require.Equal(t, []string{"evt-1", "evt-1"}, q.IDs())
}
