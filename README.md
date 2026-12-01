# KeyMatch

Sugerencias armónicas en vivo para DJs. Busca el tema que está sonando y KeyMatch muestra 10 temas del mismo género y 10 de otros géneros que combinan por tonalidad (rueda Camelot) y BPM. Arrastra cualquiera a Serato, Rekordbox, Traktor o Finder: pasa a ser el tema actual y salen sugerencias nuevas.

## Usar
1. Abre KeyMatch → **Configuración (⚙) → Agregar carpeta** y elige tu back up. Si contiene `_Serato_`, lee tus crates, BPM y tonalidades. Si es solo música, usa los tags y las carpetas.
2. Si todos tus crates cuelgan de uno (ej. "Back Up - RestoBar"), KeyMatch lo detecta como contenedor: sus subcrates son los géneros y las de abajo los subgéneros. Se puede cambiar en cada librería.
3. Escribe el tema que suena en el buscador (⌘F) y presiona Enter.

## Probar desde el código
```
npm install
npm start
```

## Compilar el instalador (.dmg) en GitHub
```
git add . && git commit -m "KeyMatch" && git push
git tag v0.5.1 && git push origin v0.5.1
```
GitHub Actions genera el `.dmg` (ventana de instalación con "arrastra a Aplicaciones") y lo publica en **Releases**. El repositorio debe ser público para que la app consulte las versiones.

## Actualizaciones
KeyMatch consulta las Releases de GitHub. Si hay una versión nueva, ofrece descargarla: baja el `.dmg`, lo abre y se cierra; solo arrastras la app a Aplicaciones para reemplazar la anterior. Para subir una versión: cambia `version` en `package.json` y crea una etiqueta nueva (`v0.5.2`).

La app no está firmada con un certificado de Apple, por eso la actualización silenciosa dentro de la app no es posible; requiere una cuenta de desarrollador de Apple.

## BPM y tonalidad
- **BPM:** se toma del número al inicio del título ("123. MI REFE" = 123 BPM). Si el título no lo tiene, se usa el BPM de Serato.
- **Tonalidad:** se usa la de Serato. Los temas que no la tienen se analizan en segundo plano (el audio se decodifica y se estima la tonalidad) y el resultado se guarda; solo se analiza una vez por tema. Es una estimación: menos precisa que Mixed In Key o Serato.
