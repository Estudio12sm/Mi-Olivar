# Mi Olivar 2.2 (página)

La app en versión web: se instala desde el navegador en iPhone, Mac, Windows y Android.
Se publica con GitHub Pages: https://estudio12sm.github.io/Mi-Olivar/
La APK y el programa de Windows se hacen en el repositorio privado `Mi-Olivar-App`, con estos mismos archivos.

- `config.js`: claves públicas de Google y Microsoft. Aquí nunca va el «secreto» de Google.
- `nube.js`: Google Drive y OneDrive. `app.js`: el resto.
- Al cambiar algo, sube el número de `V` en `sw.js`.

Datos: en el dispositivo y en la nube que elija cada persona (carpeta «Mi Olivar»: `datos.json` y las fotos).
Si se cambia lo mismo en dos sitios, gana el cambio más reciente.

Mapas: © Instituto Geográfico Nacional de España. Leaflet 1.9.4 (BSD-2-Clause).

El lector de códigos es [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) 3.1.9 (licencia MIT, en `lib/zxing-LICENSE.txt`), basado en ZXing-C++ (Apache 2.0).

Lectura de facturas en el propio aparato, en `lib/ocr/`: [Tesseract.js](https://github.com/naptha/tesseract.js) 6.0.1 y [PDF.js](https://github.com/mozilla/pdf.js) 4.10.38 (Apache 2.0).
