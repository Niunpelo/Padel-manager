# Padel Manager

Juego de simulación de pádel para el móvil. Eres el entrenador: tus jugadores juegan y tú decides el plan desde el banquillo. Ves cada partido en directo, punto a punto, en una pista 3D, y en los descansos oficiales cambias las instrucciones.

Es una app web (HTML, CSS y JavaScript) empaquetada como app de Android con [Capacitor](https://capacitorjs.com). La partida se guarda en el propio móvil. El 3D usa [Three.js](https://threejs.org) (incluido en `www/js/3d/vendor`, licencia MIT).

![Partido en directo](docs/capturas/10-directo.png)

## Cómo se juega

**Modo historia: de club de barrio a la élite.** Siete capítulos guiados por tu mentor, Paco Robles. Cada uno tiene un objetivo (llegar a cuartos en el Tour Regional, sumar puntos, ganar un Nacional, jugar una final del Pro Tour, ganar un Major) y desbloquea cosas nuevas: promesas, entrenador personal y nutricionista.

**Tu plantilla: seis jugadores.** Cada semana eliges torneo e inscribes hasta tres parejas. Cuanto más lejos llegan, más puntos y dinero.

**Tutorial.** Al crear el club, cinco pasos cortos enseñan lo básico. Se puede volver a ver desde *Ajustes*.

**El partido en directo.** Se ven todos los puntos en 3D, a x2 por defecto (también x1 y x4). Se juega a dos sets con punto de oro, tie-break a 7 y súper tie-break a 10 si hay empate a sets. Las pausas siguen el reglamento:
- cambio de lado en los juegos impares;
- sin descanso tras el primer juego de cada set;
- 90 segundos en los demás cambios de lado;
- 120 segundos entre sets;
- en el tie-break se cambia de lado cada 6 puntos, sin descanso.

**El banquillo.** Antes del partido y en cada descanso puedes cambiar:

| Instrucción | Ventaja | Riesgo |
|---|---|---|
| Globos (más) | Saca a los rivales de la red y les cansa | Un globo flojo se queda corto y te lo rematan |
| Remates (buscar el por 3) | Más puntos cerrados por arriba | Con poco remate, más fallos; además cansa |
| Voleas (apretar) | Más voleas ganadoras | Con mala volea, más bolas fuera |
| Saque (arriesgar) | Más saques directos y resto incómodo | Más dobles faltas |
| Intensidad (a tope) | Más presión en cada bola | Se cansan bastante más |
| Cargar el juego sobre un rival | Si es el débil, falla más | Cuantas más bolas recibe, más ritmo coge |

En los descansos también hay charla: motivar, calmar o hidratar y recuperar. Tu ayudante te comenta lo que ve («Ruiz lleva 5 errores de volea…»).

**Informe del rival y puntos débiles.** Cada jugador puede tener un punto débil oculto (sufre con los globos, resto flojo, se agobia con el ritmo…). Antes del partido tu ojeador te descubre uno; el resto se descubre jugando. Si tu plan ataca justo ese punto débil, el rival juega incómodo y falla más.

**Qué ha funcionado.** En cada descanso ves los juegos, ganadores y errores desde el anterior, y qué tal ha ido cada instrucción que cambiaste. Al final del partido puedes ver la mejor jugada a cámara lenta.

**Modo resumen.** Por defecto se ven en 3D solo los puntos importantes (punto de oro, bolas de break y de set, tie-breaks) y el resto pasa rápido en el marcador: un partido dura unos 5 minutos. En *Ajustes* se puede ver todo.

**Sonido.** Golpes, botes, cristal, malla, red, público que aplaude según la importancia del punto, música suave en los menús y vibración en los momentos clave. Todo se genera por código, sin archivos de audio.

**Carácter y moral.** Cada jugador tiene personalidad (líder, competidor, temperamental, tranquilo, ambicioso) y moral. Algunos piden aumento cuando ganan, otros se enfadan si no juegan, y otros clubs hacen ofertas por tus estrellas: tú decides.

**Rivales de siempre.** Roldán y Salvatierra, del club de La Ribera, suben de nivel contigo y aparecen en tus cuadros. El juego lleva vuestro cara a cara.

**El club crece.** Al principio juegas en pistas de barrio al aire libre (de día o al atardecer, con banderas que se mueven con el viento). En el Nacional, el Pro Tour y los Major, las gradas crecen hasta el estadio lleno. Puedes personalizar escudo y equipación, y los títulos van a la vitrina.

**Reto semanal y logros.** Cada semana un reto con premio en dinero, y 17 logros para coleccionar.

**Nadie es perfecto.** Cada jugador tiene un techo por golpe. Como mucho dos techos de élite (88 o más), y solo uno entre volea, víbora y remate: si uno lo es, los otros dos no pasan de 82. Además, la suma de techos está limitada.

**Entrenamiento.** Cada semana eliges qué área entrena cada jugador (ataque, defensa, mente o físico) y la carga (descanso, suave, normal o intensa). Los puntos de la semana caen al azar entre los golpes de esa área, con más probabilidad donde queda margen hasta el techo. La carga intensa hace progresar más, pero cansa y aumenta el riesgo de lesión. Más adelante puedes contratar para cada jugador un entrenador personal (entrena mejor y se lesiona menos) y una nutricionista (se cansa menos y recupera antes).

**Mercado y promesas.** En el mercado hay jugadores hechos. En promesas, chavales de 16 a 19 años con poco nivel y mucho techo.

## Probarlo en el ordenador

```
npm run serve
```

y entra en http://localhost:8080. Si lo ves en el ordenador, reduce la ventana a tamaño móvil.

Para comprobar el motor: `npm test`.

## Sacar el APK con GitHub

El flujo `.github/workflows/build-apk.yml` compila el APK cada vez que subes cambios a la rama `main` (o a mano con *Run workflow* en *Actions*). Antes de compilar ejecuta las pruebas del motor.

1. Entra en la pestaña *Actions* del repositorio y abre la última ejecución de *Compilar APK*. La primera vez tarda unos 5 a 10 minutos.
2. Descarga el APK desde *Releases* (a la derecha en la página del repositorio), mejor desde el propio móvil. También está dentro de la ejecución, en *Artifacts*.
3. Ábrelo en el móvil. Android te pedirá permiso para instalar apps de ese origen. Acepta y pulsa *Instalar*.

Todos los APK van firmados con la misma clave (`resources/debug.keystore`), así que el nuevo se instala encima del anterior. El APK es de prueba, con la clave de depuración de Android. Para publicarlo en Google Play haría falta una firma propia y un paquete `.aab`.

Si la compilación falla, abre la ejecución marcada con la cruz roja, entra en el paso que falló y copia las últimas líneas del registro.

## Cómo está organizado

```
www/                     el juego (lo que ve el móvil)
  index.html
  css/styles.css
  js/engine.js           reglas: jugadores y techos, partido punto a punto,
                         instrucciones, pausas, torneos, entreno, lesiones, historia
  js/data.js             escudos, equipaciones, personal y economía
  js/svg.js              iconos, escudo y radar de estadísticas
  js/app.js              pantallas, partido en directo, banquillo, guardado
  js/career.js           rival, moral, eventos, reto semanal, logros y vitrina
  js/audio.js            sonido y vibración (sintetizados)
  js/3d/match3d.js       pista 3D que reproduce los puntos del motor
  js/3d/vendor/          Three.js
docs/capturas/           cómo se ve
test/engine.test.js      pruebas del motor
resources/, scripts/     icono y ajustes del proyecto Android
```

El motor decide cada punto (quién golpea, con qué golpe y cómo acaba) y el 3D lo reproduce. Así la simulación es la misma se vea el partido o no, y el motor puede correr en un servidor cuando haya multijugador.

## Cosas que querrás cambiar

- **Equilibrio:** al principio de la sección de partidos de `js/engine.js` están `BASE` (ganadores y errores de cada golpe), `SENS_*` (cuánto pesa cada punto de nivel) y `FORM` (sorpresas). Los niveles de cada circuito están en `TIERS`.
- **Reglas de talento:** `ELITE`, `MAX_ELITE`, `AIR_CAP` y `BUDGET` en `js/engine.js`.
- **Historia:** textos y objetivos en `CHAPTERS`, dentro de `js/engine.js`.
- **Economía:** `js/data.js`.

## Siguientes pasos posibles

- Multijugador asíncrono: cada club inscribe parejas en torneos semanales y el servidor simula los cuadros con el mismo motor. Para dar instrucciones en directo entre dos personas haría falta un servidor en tiempo real.
- Modelos 3D de jugadores con esqueleto y animaciones grabadas, en lugar de las figuras actuales.
- Más tipos de golpe en el directo (bajada de pared, contrapared) y cámaras de repetición.
