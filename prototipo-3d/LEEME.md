# Prototipo: partido en 3D

Simulación en directo de los puntos con WebGL (Three.js), pensada para ir dentro del APK de Capacitor.

- `index.html`: pantalla del partido con marcador de TV, rótulos de golpe y botones de cámara.
- `match3d.js`: escena (pista, cristal, malla, red, focos, público), jugadores articulados y física de la bola
  (botes, cristal, malla, red, "por 3"). Cada golpe lo elige la IA según dónde puede llegar el jugador.
- `vendor/`: Three.js r170 (licencia MIT en `vendor/THREE-LICENSE`).
- `capturas/`: cómo se ve.

Para verlo: `python3 -m http.server 8080 --directory prototipo-3d` y abre http://localhost:8080.

Aún no está conectado al motor (`engine.js`): para eso, la probabilidad de punto de `pointProb` decidiría
quién gana cada punto y la escena reproduciría un peloteo que acabe con ese resultado.
