-- AIV-P1-568: this release's code stops naming `retired`; the columns stay, because the release before it still selects
-- them (ADR-004 point 3). The snapshot already omits them, so a later release drops them with a `--custom` migration.
SELECT 1;
