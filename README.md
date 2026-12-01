# KeyMatch

Sugerencias armónicas en vivo para Serato DJ (versión Mac).
Mientras tocas, KeyMatch muestra 10 temas del mismo género y 10 de otros géneros que combinan con el tema actual por tonalidad (rueda Camelot) y BPM (±10 %, también doble y mitad). Cada sugerencia se arrastra a un deck de Serato.

## Probarlo en tu Mac

1. Instala Node.js 20 o superior (https://nodejs.org).
2. En la carpeta del proyecto: `npm install` y luego `npm start`.
3. Pulsa **Elegir carpeta** y selecciona tu respaldo de música. La primera vez analiza todo; después usa una caché.

Género = tag del archivo; si está vacío, la carpeta de primer nivel. Subgénero = carpeta de segundo nivel (`Latin/Reggaeton/tema.mp3`).

## Subirlo a tu GitHub y compilarlo ahí

1. Crea un repositorio vacío en GitHub llamado **KeyMatch**.
2. En la carpeta del proyecto:
   ```
   git init
   git add .
   git commit -m "KeyMatch primera versión"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/KeyMatch.git
   git push -u origin main
   ```
3. En la pestaña **Actions** del repositorio se ejecuta "Compilar KeyMatch (macOS)". Al terminar, el `.dmg` aparece en *Artifacts*.
4. Para publicar una versión descargable: `git tag v0.1.0 && git push origin v0.1.0`. El `.dmg` queda en **Releases**.

La app no está firmada con un certificado de Apple. Al abrirla por primera vez: clic derecho sobre KeyMatch → **Abrir**, o `xattr -cr /Applications/KeyMatch.app` en la Terminal.

## Notas

- Detecta el tema leyendo `~/Music/_Serato_/History/Sessions`. Toma el último tema cargado en la sesión más reciente. Si no lo detecta, suelta un archivo sobre la tarjeta "Sonando ahora" o haz doble clic en una sugerencia.
- Los temas sin tonalidad o BPM en sus tags no se sugieren. Se escriben con Mixed In Key o con el análisis de Serato si tienes activada la escritura de tags.
- Cambia `author` en `package.json` por tu nombre.
