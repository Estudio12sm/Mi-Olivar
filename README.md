# Mi Olivar 1.0

App web instalable (iPhone, Android, Windows y Mac) para fincas, árboles, problemas con foto y ubicación, y gastos.
Sin servidor: la app se publica en GitHub Pages y los datos van al Google Drive del usuario.

## Publicar
1. Repositorio **público** `Mi-Olivar` en GitHub.
2. Subir: `subir Mi-Olivar Mi-Olivar-1.0.zip "Primera version"`
3. Settings > Pages > Deploy from a branch > `main` / `(root)` > Save.
4. Dirección: https://estudio12sm.github.io/Mi-Olivar/

## Activar Google Drive
1. Google Cloud: proyecto nuevo y activar **Google Drive API**.
2. Pantalla de consentimiento externa, permiso `drive.file`, y el Gmail del usuario como usuario de prueba.
3. Credenciales > ID de cliente OAuth > **Aplicación web**.
   - Orígenes autorizados: `https://estudio12sm.github.io`
   - URI de redirección: `https://estudio12sm.github.io/Mi-Olivar/` (con la barra final)
4. Pegar el ID en `config.js`. No hace falta el secreto: no lo subas nunca.

## Al cambiar algo
Sube el número de `V` en `sw.js`.

## Cómo guarda
- En el dispositivo: IndexedDB. En Drive: carpeta «Mi Olivar» con `datos.json` y las fotos.
- Si se cambia lo mismo en dos sitios, gana el cambio más reciente.

## Pendiente
APK para Android, OneDrive y sondas de humedad (LoRaWAN).

Mapas: © Instituto Geográfico Nacional de España. Leaflet 1.9.4 (licencia BSD-2-Clause).
