test('parallel partial refunds never exceed the capture', async ({ api }) => {
  const capture = await api.capture(10000);
  await Promise.allSettled([api.refund(capture, 6000), api.refund(capture, 6000)]);
  expect(await api.refunded(capture)).toBeLessThanOrEqual(10000);
});
