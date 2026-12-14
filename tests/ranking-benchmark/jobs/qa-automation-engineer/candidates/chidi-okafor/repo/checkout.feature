Feature: Checkout
  Scenario: Pay by card
    Given a basket with one item
    When the customer pays by card
    Then the order is confirmed
