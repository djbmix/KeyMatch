# KeyMatch

Sugerencias armónicas en vivo para DJs. Cuando cargas un tema en un deck de Serato DJ Pro 4, KeyMatch lo detecta y muestra 10 temas del mismo género y 10 de otros géneros que combinan por tonalidad (rueda Camelot) y BPM. Arrastra cualquiera a un deck: pasa a ser el tema actual y salen sugerencias nuevas.

## Cómo funciona
- **Biblioteca:** lee la base de Serato 4 (`~/Library/Application Support/Serato/Library/master.sqlite`) trabajando siempre sobre una copia; no modifica nada de Serato. Usa la tonalidad y el BPM que Serato ya analizó.
- **BPM:** el número al inicio del título ("123. MI REFE" = 123 BPM); si no lo tiene, el de Serato.
- **Género:** tus crates (el crate madre, como "Back Up - RestoBar", se detecta solo) y, para los temas sin crate, la carpeta de su ruta.
- **Tema actual:** el último que cargaste en un deck (historial de Serato). Clic en un deck para fijarlo como referencia. También puedes buscar un tema a mano (⌘F).
- **Temas sin tonalidad:** KeyMatch no los analiza. Analízalos en Serato (selecciónalos, clic derecho → Analizar archivos) y aparecen solos.
- Usa el programa `sqlite3` que ya trae macOS.

## Probar desde el código
```
npm install
npm start
```

## Compilar el instalador (.dmg) en GitHub
```
git add . && git commit -m "KeyMatch" && git push
git tag v0.6.0 && git push origin v0.6.0
```
GitHub Actions genera el `.dmg` y lo publica en **Releases**. El repositorio debe ser público para que la app consulte las versiones.

## Actualizaciones
KeyMatch consulta las Releases de GitHub. Si hay una versión nueva ofrece descargarla: baja el `.dmg`, lo abre y se cierra para que arrastres la app a Aplicaciones. La app no está firmada con certificado de Apple, por eso no puede actualizarse sola en silencio.
