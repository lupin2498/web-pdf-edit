# Text recogniser: trained data

`vie.traineddata` is what Tesseract needs to read Vietnamese (it also reads
the Latin letters, digits and signs of English). It is the file of the project
[tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast), taken
unchanged from the Ubuntu package `tesseract-ocr-vie` 1:4.1.0-2
(`/usr/share/tesseract-ocr/5/tessdata/vie.traineddata`).

- 531,275 bytes, SHA-256 `79df64caf7bcfb2a27df5042ecb6121e196eada34da774956995747636d5bfa1`
- Copyright Google Inc. and the Tesseract authors, Apache License 2.0

The engine itself is the npm package `tesseract.js-core` (Apache License 2.0).
`scripts/build.mjs` writes both, with their licence, to `assets/ocr-<hash>/`;
the browser fetches them when a scanned page is opened for editing for the
first time, and reads the page on the computer of the user.
