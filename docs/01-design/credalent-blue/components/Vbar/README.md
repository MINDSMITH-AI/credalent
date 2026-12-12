# Vbar

A small bar chart for up to about eight values. `.cr-vbar` holds one column per value: the number in `<b>`, the bar `<i style="height:N%">`, the label.

- Bars are the quiet `score-track`; the one that matters takes `.is-on` (`score-fill`), a verified one `.is-ok`. A target is drawn as an outlined bar.
- Every bar prints its number, so colour is never the only signal. You provide the values, labels and which bar is on.
