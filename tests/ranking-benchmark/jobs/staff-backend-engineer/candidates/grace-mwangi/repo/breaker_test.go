func TestHalfOpenAdmitsOneProbe(t *testing.T) {
	b := openBreaker(t)
	clock.Advance(b.Cooldown)
	require.Equal(t, 1, concurrentAllows(b, 50))
}
