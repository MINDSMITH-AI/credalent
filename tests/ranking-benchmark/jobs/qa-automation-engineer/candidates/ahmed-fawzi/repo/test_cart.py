def test_add_to_cart(driver):
    driver.get(SHOP)
    driver.find_element(By.CSS_SELECTOR, ".add").click()
    time.sleep(5)
    assert driver.find_element(By.ID, "count").text == "1"
