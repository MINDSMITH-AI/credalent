def test_book_open_slot(app):
    app.pick_clinic("A").pick_slot(0).confirm()
    assert app.confirmation.is_displayed()
