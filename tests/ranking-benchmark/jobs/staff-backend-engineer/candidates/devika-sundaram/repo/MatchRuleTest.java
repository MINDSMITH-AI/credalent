@Test void partialPaymentLeavesRemainderOpen() {
    var result = matcher.match(order("O-1", 10000), line("O-1", 4000));
    assertThat(result.openMinor()).isEqualTo(6000);
}
