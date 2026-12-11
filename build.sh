#!/bin/sh
# v39: app.js / style.css 를 고치면 이걸 돌려서 압축본(app.min.js, style.min.css)을 다시 만들어 (Node 필요)
npx --yes terser app.js --module -c passes=2 -m -o app.min.js
npx --yes lightningcss-cli --minify style.css -o style.min.css
