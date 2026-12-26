const fs = require('fs'), r = f => fs.readFileSync(f, 'utf8'), b = f => fs.readFileSync('node_modules/' + f).toString('base64');
const font = (n, w, f) => `@font-face{font-family:"${n}";font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${b(f)}) format("woff2")}`;
const put = (h, k, v) => h.replace(k, () => v), js = s => s.replace(/<\/script/gi, '<\\/script').replace(/\/\/# sourceMappingURL.*/g, '');
let h = r('template.html');
h = put(h, '/*FONTS*/', font('Alfa Slab One', 400, '@fontsource/alfa-slab-one/files/alfa-slab-one-latin-400-normal.woff2') + font('Archivo', '100 900', '@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2'));
h = put(h, '/*PEER*/', '/*! PeerJS, licença MIT, https://peerjs.com */' + js(r('node_modules/peerjs/dist/peerjs.min.js')));
h = put(h, '/*ENGINE*/', js(r('engine.js'))); h = put(h, '/*UI*/', js(r('ui.js')));
fs.writeFileSync('../index.html', h); console.log(h.length);
