# Escribana Eliana Isbarbo Gfeller

Sitio web de la escribana **Eliana Isbarbo Gfeller**, en Rosario, departamento
de Colonia (Uruguay). Landing de una sola página con información de servicios
notariales, reserva de turnos conectada a Google Calendar, contacto por
WhatsApp, ubicación y preguntas frecuentes.

🔗 **En línea:** https://www.escribaniaisbarbo.com.uy/

## Tecnología

HTML, CSS y JavaScript puro. **Sin frameworks, sin dependencias y sin paso de
compilación**. La agenda usa funciones de Vercel en `api/` (Node.js, también
sin dependencias).

## Estructura

```text
.
├── index.html                       Página completa y datos estructurados
├── robots.txt                       Reglas de rastreo y ubicación del sitemap
├── sitemap.xml                      URL canónica enviada a buscadores
├── vercel.json                      Redirección al dominio canónico
├── assets/
│   ├── styles.css                   Estilos del sitio
│   ├── main.js                      Navegación, reserva, contacto y copia de dirección
│   ├── service-messages.js          Mensajes contextuales por trámite
│   ├── hours.js                     Horario por fechas: agenda, página y datos para Google
│   ├── fields.js                    Reglas y avisos de nombre, correo y teléfono: página y servidor
│   └── imágenes y favicons
├── api/                             Funciones de Vercel de la agenda
│   ├── booking-config.js            Si la agenda y el formulario están prendidos, y la clave de Turnstile
│   ├── availability.js              Horarios libres y ocupados
│   ├── bookings.js                  Confirmación del turno
│   ├── anular-turno.js              Página para anular un turno desde el correo
│   ├── consultas.js                 Formulario de consultas por correo
│   ├── _security.js                 Interruptor, origen y verificación de Turnstile
│   └── _lib/                        Código compartido; el guion bajo evita que se publique
│       ├── booking.js               Reglas: horario, duración, anticipación, trámites
│       ├── google-calendar.js       Cliente de Calendar con cuenta de servicio
│       ├── reservations.js          Creación y anulación del turno sin duplicados
│       ├── booking-emails.js        Correos de confirmación y aviso
│       ├── contact.js               Validación y correo de las consultas
│       ├── email-domain.js          Revisa que exista lo que va después de la @ del correo
│       └── client-calendar.js       Enlace de Google Calendar y archivo .ics
├── tests/                           Pruebas unitarias (Google y correo simulados)
├── carteles/                        QR de /reservar, carteles e imagen para WhatsApp (no se publica)
├── CLAUDE.md                        Instrucciones para agentes (reseñas, reglas)
└── README.md
```

## Ver el sitio localmente

Desde la carpeta del proyecto:

```bash
python3 -m http.server 8000
```

Luego abrir http://localhost:8000 en el navegador.

## Convenciones visuales

**Filos de color.** El filo lateral de 4px se reserva para elementos que
aparecen repetidos en lista: las tarjetas de **Servicios** (verde) y las
**preguntas frecuentes** (rojo). Ahí funciona como pauta vertical y se lee como
sistema.

No se usa en bloques únicos, como las tarjetas de **Contacto** y **Ubicación**:
en móvil las columnas se apilan y cada tarjeta queda sola en pantalla, donde un
filo sin hermanos al lado parece un borde a medio pintar en vez de una marca de
familia. Esas tarjetas se distinguen por su título y su contenido.

La regla vive comentada en `assets/styles.css`, bajo `FILOS DE COLOR`.

## Agenda y contacto desde la página

- **Agendar turno** está en la entrada (la portada): abre la ventana directo
  en la agenda («Elegí día y horario»). Si la agenda está apagada, se oculta.
- La sección **Contacto y ubicación** (`#contactar`, «Contacto» en el menú y en
  el pie) es para escribir: **¿Cómo preferís escribirnos?**, con **WhatsApp**
  al +598 91 048 471 (mensaje preparado según el trámite) y **Escribir por
  correo** (el formulario, ver abajo). Debajo, una línea recuerda la agenda:
  «¿Venís al escritorio? Agendá tu turno: te atendemos a la hora que elijas,
  sin esperas.» (sin agenda, no se muestra). Al lado, **Dónde encontrarnos**: dirección, horario y mapa.
- Los **Consultar** de Servicios y el enlace «contactarme» abren el menú
  **«Consulta / ¿Cómo preferís consultarnos?»**, solo para escribir: WhatsApp
  y correo, con el trámite ya elegido.
- El **botón flotante** va directo a WhatsApp.
- `/reservar` (el QR de los carteles) abre la agenda directo.

El enlace de WhatsApp funciona aunque JavaScript no esté disponible. La página
habla en plural, por el equipo (escribanía e inmobiliaria).

### Consulta por correo

**El correo de Eliana no aparece en la página** (ni a la vista ni en los
datos para Google), para que los robots que juntan direcciones no lo
encuentren. Las consultas por correo llegan por un formulario:

- La persona deja **nombre y apellido** y **su correo** (obligatorios), el
  **trámite** (opcional; si vino desde Servicios, ya viene elegido) y **su
  consulta**, de hasta **2000 caracteres** con un contador, y marca el mismo
  consentimiento que la agenda (obligatorio; el servidor también lo exige).
- `api/consultas.js` valida los datos, verifica Turnstile (con su propia
  action, `consulta`: un token de la agenda no sirve) y le manda a Eliana un
  correo con **«Responder a» = el correo de la persona**. Eliana toca
  «Responder» y recién ahí la persona ve su correo.
- A la persona **no** se le manda copia: alguien podría poner el correo de otro
  y usar el formulario para mandarle correos. Ve la confirmación en pantalla.
- Usa las mismas claves que los correos de la agenda (Turnstile y Resend) y va
  al mismo destino (`BOOKING_NOTIFY_EMAIL` o el correo de Eliana). **No
  depende de la agenda**: sigue andando aunque `BOOKING_ENABLED` esté apagado.
  Para apagarlo, `CONTACT_FORM_ENABLED=false` en Vercel; sin las claves, la
  página no muestra la opción.

### Nombre, correo y teléfono

Las reglas y los avisos están en un solo archivo, `assets/fields.js`, que usan
los dos formularios (agenda y consulta) en la página y en el servidor. Si se
cambia una regla o un aviso, se cambia ahí y se renueva su `?v=` en
`index.html`. Los largos máximos (`LIMITS`) también van como `maxlength` en
`index.html`; una prueba avisa si no coinciden.

- **Nombre:** al menos dos letras.
- **Correo:** es permisivo con lo que va antes de la @ (acepta `_`, `-`, `/`,
  `+`, `ñ`…). Frena solo lo que ningún correo puede llevar: espacios, otra @,
  `< > ( ) [ ] \ , ; :`, comillas, o un punto al principio, al final o dos
  seguidos. Después de la @ pide partes separadas por puntos y una
  terminación de 2 letras o más (`.com`, `.uy`).
- **El servidor revisa además que exista lo que va después de la @**
  (`api/_lib/email-domain.js`, preguntándole al DNS): frena `asdf@asdf.asdf`
  o `nombre@gmail.con`. Si el DNS no contesta, el correo se acepta. Que la
  casilla exista no se puede saber sin mandarle un código a la persona.
- **Sugerencia:** si el correo parece tener un error de tipeo en un correo
  común (`gmial.com`, `gmail.con`, `hotmial.com`, Gmail con otra terminación,
  tildes en Gmail o Hotmail), debajo del campo aparece «¿Quisiste decir
  nombre@gmail.com?» con un botón «Sí, corregir». No frena el envío.
- **Teléfono** (solo en la agenda): números, espacios, `+`, guiones, puntos y
  paréntesis, con entre 8 y 15 números. Admite números de otros países.

## Agenda en línea

El turno se **confirma al instante**. Las funciones de Vercel consultan el
calendario de Eliana con una cuenta de servicio de Google, crean el evento
con el trámite y los datos del cliente, y mandan dos correos con
Resend: la confirmación al cliente (con dirección y enlace de WhatsApp para
cancelar) y un aviso a Eliana. Al cliente no se lo agrega como invitado del
evento.

La confirmación también trae un enlace para agregar el turno a Google Calendar
y un archivo `turno.ics` adjunto para iPhone, Outlook y otros calendarios. Es
una copia: si Eliana mueve o anula el turno, la del cliente no cambia.

Como cualquiera puede escribir un correo ajeno al reservar, la confirmación
dice que, si no reservaste ningún turno, ignores el mensaje, y trae un enlace
para anularlo (`/api/anular-turno`). El enlace lleva el id del evento y una
clave aleatoria que se guarda en el propio evento al crearlo: solo sirve para
ese turno y vence cuando el turno empieza. Abrirlo no anula nada; muestra el
turno y un botón, porque algunos programas de correo abren los enlaces solos
para revisarlos. Al confirmar se borra el evento, el horario queda libre y
Eliana recibe un aviso.

Reglas, centralizadas en `api/_lib/booking.js` (el horario, en `assets/hours.js`):

- Lunes a viernes, en turnos de 45 minutos. El horario va por tramos de fechas
  (`SITE_HOURS` en `assets/hours.js`; `booking.js` los lee de ahí). Desde el
  1 de diciembre de 2026 hay uno solo:
  - De 9:00 a 12:30 y de 15:00 a 19:00. **La persona elige la hora** con una
    ruedita (desde el 21 de diciembre de 2026; antes había horarios fijos):
    cualquier hora **cada 5 minutos** cuyo turno termine antes del cierre, o
    sea que lo último es 11:45 a la mañana y 18:15 a la tarde. Para cambiar
    cada cuánto se elige, cargá `BOOKING_STEP_MINUTES` en Vercel (por ejemplo,
    `15`) y volvé a desplegar.
  - Entre un turno y el siguiente quedan **10 minutos de margen** por si
    alguno se alarga. Es uno solo, no se suma de los dos lados: si un turno
    termina 10:25, el siguiente puede empezar 10:35. Vale también contra lo
    que Eliana tenga anotado en el calendario. Para cambiarlo, cargá
    `BOOKING_GAP_MINUTES` (por ejemplo, `15`; con `0` los turnos van
    seguidos).
  - Con hora libre una mañana puede rendir menos: turnos a las 9:40 y a las
    11:05 dejan huecos donde no entra otro de 45 minutos.
  - Los tramos anteriores (9:30 a 12:30 hasta el 30 de noviembre, y las
    mañanas cerradas del 2 al 23 de noviembre) se borraron al pasar. Para un
    cambio con fecha (un cierre, otro horario), se agrega un tramo con su
    `from` y, cuando pasa, se borra el que quedó viejo.
  - **El horario se cambia en un solo lugar: `assets/hours.js`
    (`SITE_HOURS`).** De ahí salen los turnos de la agenda
    (`api/_lib/booking.js` lo lee), el horario de la página (la franja de
    arriba, «Dónde encontrarme» y el pie, según la fecha de Uruguay) y el de
    los datos para Google. Estos van escritos fijos en `index.html` (con la
    vigencia de cada tramo cuando hay más de uno), para que los lea cualquier
    buscador: si no
    coinciden con `hours.js`, `node --test` falla y muestra el bloque correcto
    para pegar. Ahí también van
    las aclaraciones de cada franja («solo con agenda» a la mañana y
    «atención normal» a la tarde). Después de editarlo,
    renovar el `?v=` de `hours.js` en `index.html`. El horario escrito en
    `index.html` queda sólo para quien no tiene JavaScript.
- Hasta 45 días hacia adelante.
- **Desde mañana, a cualquier hora, y nunca para el mismo día.** Hoy a la
  noche se puede agendar mañana a las 9:00; un viernes, lo primero es el
  lunes. Se eligió así porque si Eliana está en una escritura, un turno para
  dentro de unas horas no le da margen. Para cambiarlo, cargá
  `BOOKING_MIN_NOTICE_DAYS` en Vercel (`2` es desde pasado mañana; `0`
  permite el mismo día con horas que todavía no empezaron) y volvé a
  desplegar.
- Un evento con horario bloquea los horarios que toca si está marcado como
  **Ocupado** (lo normal); si está como Disponible, no bloquea.
- Un evento **de todo el día** en el calendario de turnos bloquea el día entero,
  aunque Google lo marque como Disponible (lo hace por defecto). Así Eliana
  cierra un día (feriado, licencia, trámite fuera) con solo anotarlo. No
  bloquean los cumpleaños, la ubicación de trabajo ni las invitaciones que
  rechazó.

Dos personas no pueden tomar el mismo horario: cada turno usa un id de evento
fijo por hora y Google rechaza el segundo. Como cada uno elige la hora, dos
turnos distintos también pueden pisarse (9:40 y 9:45): después de crear el
turno, y en cada reintento, se revisa si quedó otro de la página a menos del
margen. Si el otro llegó antes, o en el mismo segundo (Google guarda la hora
de creación al segundo), este se borra y la persona recibe "Ese horario acaba
de ocuparse": nunca quedan los dos. Si Google no responde a esa revisión, el
turno queda confirmado. Si un envío se reintenta, se reconoce y no se
duplica. Si Eliana borra o mueve un turno, el horario vuelve a quedar libre.

### Enlace para carteles: `/reservar`

`www.escribaniaisbarbo.com.uy/reservar` lleva directo a la agenda. Está
**impreso en carteles con QR**, así que no se borra ni se le cambia el nombre:
si la página cambia, se ajusta la redirección y el cartel sigue sirviendo.

- `vercel.json` lo redirige (temporal, 307) a `/?reservar#contactar`.
- `assets/main.js` ve el parámetro, lo borra de la dirección y, si la agenda
  está prendida, abre la ventana en el paso de la agenda. Si está apagada, la
  página queda en la sección de reserva con WhatsApp.
- El QR está en `carteles/` en SVG (para imprenta, se agranda sin perder
  calidad), PDF y PNG de 2050 px. Es negro sobre blanco, con corrección de
  errores Q (aguanta un 25 % de daño) y el margen blanco que exige la norma: al
  armar el cartel no hay que recortarle el borde ni cambiarle los colores.
- El aviso para la puerta (A4) está en `carteles/aviso-reservas.html` y su
  PDF al lado. Después de editar el HTML, el PDF se regenera con Chrome:

  ```bash
  cd carteles
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless \
    --no-pdf-header-footer --virtual-time-budget=8000 \
    --print-to-pdf="$PWD/aviso-reservas.pdf" "file://$PWD/aviso-reservas.html"
  ```

- La hoja para el escritorio de la recepción está en
  `carteles/reserva-turno-recepcion.html` y su PDF al lado: un A4 con dos
  carteles iguales de "Agendá tu turno" (se pega entera o se corta por la
  línea punteada). El PDF se regenera con el mismo comando, cambiando el
  nombre del archivo.
- La imagen para el estado de WhatsApp está en
  `carteles/estado-whatsapp-agenda.html` (1080 × 1920 px). No lleva QR,
  porque se mira en el teléfono: la dirección va escrita y el enlace se pone
  en el texto del estado. Tiene dos PNG: `estado-whatsapp-agenda.png`, con el
  aviso del 1 de diciembre, y `estado-whatsapp-agenda-informativo.png`, sin
  ese aviso, para usar después. Después de editar el HTML, se regeneran con
  Chrome; la informativa se arma abriendo el HTML con `#informativo` al final:

  ```bash
  cd carteles
  chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  for v in "" "-informativo"; do
    "$chrome" --headless --hide-scrollbars --force-device-scale-factor=1 \
      --virtual-time-budget=8000 --window-size=1080,1920 \
      --screenshot="$PWD/estado-whatsapp-agenda$v.png" \
      "file://$PWD/estado-whatsapp-agenda.html${v:+#informativo}"
  done
  ```

### Configuración en Vercel

| Variable | Contenido |
| --- | --- |
| `BOOKING_ENABLED` | `true` para prender la agenda. Cualquier otro valor la apaga. |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | JSON completo de la clave de la cuenta de servicio. |
| `BOOKING_CALENDAR_ID` | Calendario donde se crean los turnos: `esc.isbarbo@gmail.com`. |
| `BOOKING_BLOCKING_CALENDAR_IDS` | Opcional: otros calendarios que bloquean horarios, separados por coma. |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | Claves de Cloudflare Turnstile. |
| `RESEND_API_KEY` | La carga la integración de Resend del Marketplace. |
| `BOOKING_EMAIL_FROM` | Remitente con dominio verificado en Resend. |
| `BOOKING_NOTIFY_EMAIL` | Opcional: a quién avisar de cada turno y de cada consulta (por defecto, el correo de Eliana). |
| `CONTACT_FORM_ENABLED` | Opcional: `false` apaga el formulario de consultas por correo. Sin la variable, anda si están Turnstile y Resend. |
| `BOOKING_ALLOWED_ORIGINS` | `https://www.escribaniaisbarbo.com.uy` |
| `BOOKING_MIN_NOTICE_DAYS` | Opcional: desde cuántos días después de hoy se agenda (1 por defecto: desde mañana, nunca el mismo día). |
| `BOOKING_DURATION_MINUTES` | Opcional: duración del turno (45 por defecto). |
| `BOOKING_GAP_MINUTES` | Opcional: margen entre un turno y el siguiente (10 por defecto). |
| `BOOKING_STEP_MINUTES` | Opcional: cada cuántos minutos se puede elegir la hora (5 por defecto). |

Cada calendario de la tabla tiene que estar compartido con el correo de la
cuenta de servicio (`turnos-web@escribania-turnos.iam.gserviceaccount.com`):

- El de los turnos, con **Hacer cambios (ver eventos privados como
  libre/ocupado)**. Es el permiso más acotado que permite reservar: la página
  no lee los detalles de los eventos privados de Eliana. Por eso los turnos se
  crean como eventos normales y no privados: con ese permiso Google rechaza los
  privados. Con "Ver solo libre/ocupado" la página muestra horarios pero no
  puede reservar.
- Los que solo bloquean horarios, con **Ver solo libre/ocupado**.

Compartir un calendario no se puede desde la app del celular: hay que usar
calendar.google.com (en el celular, en la versión para computadoras).

Si falta cualquiera de las obligatorias, o si `BOOKING_ENABLED` no vale `true`,
la agenda se apaga sola: las funciones responden 503 sin tocar Google y la
página oculta **Agendar turno** y deja WhatsApp. Es la forma de apagarla ante
un problema sin tocar el código.

En Preview se pueden usar las claves de prueba de Turnstile con
`TURNSTILE_TEST_MODE=true`; en Production ese modo se ignora.

## Publicación

El sitio se publica automáticamente con **Vercel** desde la rama `main`. Cada
`git push` inicia un nuevo despliegue.

El host canónico es `www.escribaniaisbarbo.com.uy`. La redirección permanente
desde el dominio sin `www` se configura en `vercel.json` y conserva la ruta y
los parámetros. También se redirige `p-gina-de-eliana.vercel.app`, la
dirección que Vercel le da al proyecto, porque ahí la agenda no funciona: solo
acepta pedidos desde el dominio de la escribanía. Las direcciones de las
Preview son otras y no se redirigen. Los documentos de trabajo y las pruebas quedan fuera del
despliegue mediante `.vercelignore`.

## Estadísticas de visitas

La página usa **Vercel Web Analytics**, activado el 2026-11-24. Se ve en el
panel de Vercel, en el proyecto, pestaña **Analytics**: visitas, visitantes,
países, de dónde llegan y si usan celular o computadora. No usa cookies ni
guarda datos personales, por eso no hace falta pedir permiso a los visitantes.

- Está en `index.html`, en el comentario "Estadísticas de visitas". La página
  para anular un turno no lo lleva, porque su dirección tiene el código del
  turno.
- En el plan gratis (Hobby) es gratis: incluye 50.000 eventos por mes,
  compartidos entre todos los proyectos de la cuenta, y muestra el último mes.
  Si se pasa del límite no se cobra; deja de juntar datos hasta el mes
  siguiente. Los eventos personalizados (por ejemplo, contar clics en un
  botón) son solo del plan Pro.
- El gráfico **Requests Count** de **Observability** es otra cosa: cuenta cada
  archivo que pide el navegador (la página, los estilos, las fotos, las
  fuentes, las llamadas a la agenda) y también a los robots de Google. Una sola
  visita suma varias solicitudes.

## Validación local

```bash
node --test tests/*.test.js
for f in assets/*.js api/*.js api/_lib/*.js; do node --check "$f"; done
```

Las pruebas no llaman a Google, Turnstile ni Resend: simulan sus respuestas.

## Avisos

Debajo de la presentación inicial aparece **Avisos** solo cuando hay al menos
un aviso activo y vigente. Sin avisos, el bloque no ocupa espacio. No agrega
enlaces al menú ni necesita una API o base de datos.

Además, la primera vez que alguien entra, el aviso se abre en una **ventana**
con el mismo diseño, a los 0,7 segundos. El navegador recuerda el `id` de los
avisos ya mostrados (clave `avisos-vistos`), así que la ventana sale una sola
vez por aviso; un aviso nuevo, con otro `id`, vuelve a abrirla y muestra solo
ese. No se abre a
quien llega desde `/reservar` (el QR del cartel), que va directo a la agenda.
Si la cierran sin leer, el aviso sigue en la sección.

Cada aviso sigue el diseño del cartel impreso (`carteles/aviso-reservas.html`):
etiqueta roja "Aviso", una línea previa, el título con la parte clave en rojo,
el detalle en gris y un botón. El fondo continúa el crema del hero.

El contenido se administra en `assets/notices-data.js`. Cada entrada tiene
`id`, `active`, `title`, `paragraphs` (lista de párrafos), y opcionalmente
`lead` (la línea sobre el título), `highlight` (la segunda línea del título,
en rojo) y `link: { label, href }`. En los párrafos, `**texto**` va en
negrita. El enlace puede ser una ruta local o una URL HTTPS. Se muestra en el
orden de la lista, con el mismo formato en móvil y escritorio.

- `active: false` permite retirar un aviso sin borrarlo.
- `startsOn` y `endsOn` son opcionales (`null` si no hay límite), en formato
  `AAAA-MM-DD`. Ambos días se incluyen, según la fecha de Uruguay. Estas fechas
  controlan **cuándo se publica el aviso**, no cuándo empieza el cambio anunciado.
- Para ocultarlos todos, dejar `window.SiteNotices = [];`.
- Los avisos futuros, vencidos, incompletos o con fechas inválidas se omiten.
  La vigencia se comprueba al cargar y cada minuto mientras la página está abierta.

Después de editar el contenido, renovar el `?v=` de `notices-data.js` en
`index.html` y publicar mediante el despliegue habitual. Los avisos son públicos:
no cargar información privada. Si JavaScript no está disponible, el bloque
permanece oculto y el resto de la página sigue funcionando.

## Opiniones

La sección **Opiniones**, antes del pie, muestra reseñas del Perfil de Empresa
de Google copiadas a mano, tal cual las escribió cada persona, con el nombre y
la inicial del apellido. Van en un carrusel de una sola fila que se desliza
para los costados: se ven dos (en el celular vertical, una centrada y el
borde de sus vecinas). Las flechas dan la vuelta al llegar a una punta; con
mouse van a los costados y en pantallas táctiles, debajo. Las reseñas que no entran en 7 líneas llevan "Leer más", que las abre
enteras en la misma tarjeta. Tiene un botón para dejar una reseña
(`g.page/r/…/review`) y otro para ver todas en Google Maps. Los pasos para
actualizarlas están en `CLAUDE.md`, sección "Actualizar las reseñas". No llevan
datos estructurados: Google no admite reseñas propias publicadas en el sitio
para mostrar estrellas.

## Pendientes de contenido

- [ ] Cargar coordenadas verificadas y el Perfil de Empresa oficial en los datos
      estructurados.
- [ ] Armar una plantilla prolija (HTML) para los correos de la agenda, con la
      versión en texto plano como alternativa.

## Datos de la escribanía

- **Dirección:** Sarandí 294 esquina 18 de Julio, Rosario, Colonia, Uruguay
- **Teléfono / WhatsApp:** +598 91 048 471
- **Correo:** esc.isbarbo@gmail.com (no se publica en la página: las consultas llegan por el formulario)
- **Horario:** por tramos de fechas, en `assets/hours.js` (ver «Agenda en línea», más arriba)
