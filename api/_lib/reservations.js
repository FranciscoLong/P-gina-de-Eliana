"use strict";

/*
  Creación del turno en Google Calendar sin base de datos.

  El evento de cada horario usa un id determinístico ("turno" + fecha + hora +
  "v" + n). Google rechaza con 409 un id que ya existe en el calendario, así que
  si dos personas confirman la misma hora a la vez, solo una inserción
  prospera: el calendario hace de candado.

  Como cada persona elige la hora, dos turnos distintos pueden pisarse (9:40 y
  9:45) y sus ids no chocan. Por eso, después de crear el turno (y en cada
  reintento) se revisa si quedó otro turno de la página demasiado cerca: si
  lo hay y llegó antes o en el mismo segundo, este se borra. Nunca quedan los
  dos; si llegaron en el mismo segundo y se vieron, pueden ceder los dos.

  El sufijo n existe porque un id borrado sigue ocupado en Google: si Eliana
  cancela o mueve un turno, el horario vuelve a quedar libre y el siguiente se
  crea con n + 1. La clave de idempotencia del navegador viaja en las
  propiedades privadas del evento y permite reconocer un reintento del mismo
  envío sin duplicar el turno.

  Cada turno guarda además una clave aleatoria (cancelKey). El enlace para
  anular del correo la lleva junto al id del evento: como nadie más la conoce,
  no hace falta firmar nada ni guardar estado aparte.
*/

const crypto = require("node:crypto");
const { UTC_OFFSET, overlaps, withMargin } = require("./booking");

const MAX_ID_SUFFIX = 20;
// Google guarda cumpleaños y ubicación de trabajo como eventos de todo el día: no son ausencias.
const NON_BLOCKING_EVENT_TYPES = new Set(["birthday", "workingLocation"]);
const OFFICE_ADDRESS = "Sarandí 294 esquina 18 de Julio, Rosario, Colonia, Uruguay";

class SlotTakenError extends Error {
  constructor() {
    super("Ese horario acaba de ocuparse.");
    this.name = "SlotTakenError";
    this.status = 409;
  }
}

function eventIdFor(slot, suffix) {
  // "2026-10-07T09:30:00-03:00" → "turno202610070930v0" (solo a-v y 0-9).
  return `turno${slot.start.slice(0, 10).replace(/-/g, "")}${slot.start.slice(11, 16).replace(":", "")}v${suffix}`;
}

function occupiesSlot(event, slot) {
  return Boolean(event)
    && event.status !== "cancelled"
    && Date.parse(event.start?.dateTime) === Date.parse(slot.start);
}

function isWebBooking(event) {
  return event?.extendedProperties?.private?.source === "web";
}

// "Sucesiones · Ana Pérez": el título del evento sin el prefijo que le pone buildEvent.
function bookingTitle(event) {
  return String(event.summary || "").replace(/^Turno: /, "");
}

// Los turnos nuevos guardan el trámite; los anteriores solo lo tienen en el título.
function bookingService(event) {
  return event.extendedProperties?.private?.service || bookingTitle(event).split(" · ")[0];
}

function declinedByOwner(event) {
  return (event.attendees || []).some((attendee) => attendee.self && attendee.responseStatus === "declined");
}

function blocksWholeDay(event) {
  return Boolean(event.start?.date)
    && event.status !== "cancelled"
    && !NON_BLOCKING_EVENT_TYPES.has(event.eventType)
    && !declinedByOwner(event);
}

/*
  Horarios bloqueados: lo ocupado de todos los calendarios (freeBusy) más los
  eventos de todo el día del calendario de turnos. Google crea los de todo el
  día como "Disponible" y freeBusy no los ve, pero para Eliana marcar un día
  entero quiere decir que ese día no atiende. Los eventos con horario siguen
  la marca de Ocupado/Disponible que tengan.
*/
async function blockedIntervals(calendar, { calendarId, blockingCalendarIds }, timeMin, timeMax) {
  const [busy, events] = await Promise.all([
    calendar.busyIntervals(blockingCalendarIds, timeMin, timeMax),
    calendar.listEvents(calendarId, { timeMin, timeMax })
  ]);
  const wholeDays = (events.items || []).filter(blocksWholeDay).map((event) => ({
    start: `${event.start.date}T00:00:00${UTC_OFFSET}`,
    end: `${event.end.date}T00:00:00${UTC_OFFSET}`
  }));
  return busy.concat(wholeDays);
}

function describeBooking(booking, bookedAt) {
  return [
    `Trámite: ${booking.service}`,
    `Nombre: ${booking.name}`,
    `Teléfono: ${booking.phone}`,
    `Correo: ${booking.email}`,
    "",
    "Consulta:",
    booking.details,
    "",
    `Agendado desde escribaniaisbarbo.com.uy el ${bookedAt}.`
  ].join("\n");
}

/*
  El evento no se marca como privado: Google le prohíbe a la cuenta de servicio
  crear eventos privados cuando solo ve los privados como libre/ocupado, que es
  el permiso más acotado. El calendario de Eliana no es público ni está
  compartido con otras personas, así que los datos del cliente solo los ve ella.
*/
function buildEvent(id, booking, bookedAt, cancelKey) {
  return {
    id,
    summary: `Turno: ${booking.service} · ${booking.name}`,
    description: describeBooking(booking, bookedAt),
    location: OFFICE_ADDRESS,
    start: { dateTime: booking.slot.start, timeZone: "America/Montevideo" },
    end: { dateTime: booking.slot.end, timeZone: "America/Montevideo" },
    transparency: "opaque",
    extendedProperties: {
      private: { source: "web", bookingKey: booking.idempotencyKey, service: booking.service, cancelKey }
    }
  };
}

async function findOwnEvent(calendar, calendarId, booking) {
  for (let suffix = 0; suffix < MAX_ID_SUFFIX; suffix += 1) {
    const event = await calendar.getEvent(calendarId, eventIdFor(booking.slot, suffix));
    if (!event) {
      return null;
    }
    if (occupiesSlot(event, booking.slot)
      && event.extendedProperties?.private?.bookingKey === booking.idempotencyKey) {
      return event;
    }
  }
  return null;
}

/*
  ¿El otro turno llegó antes que este, o a la vez? Google guarda la hora de
  creación al segundo: con la misma hora no se sabe quién llegó primero y
  este cede. Así, en el peor caso ceden los dos y los dos eligen otra hora,
  pero nunca quedan los dos. (Desempatar por id no sirve: el que revisó
  primero ya decidió quedarse sin ver al otro.)
*/
function notAfter(other, event) {
  return (Date.parse(other.created || "") || 0) <= (Date.parse(event.created || "") || 0);
}

/*
  Otro turno de la página que llegó antes que este (o a la vez) y a menos del
  margen: este sobra. Solo cuentan los turnos de la página: un evento de
  Eliana que ya estaba lo detecta freeBusy antes de crear nada.
*/
async function earlierRival(calendar, calendarId, event, guarded) {
  const { items } = await calendar.listEvents(calendarId, { timeMin: guarded.start, timeMax: guarded.end });
  return (items || []).find((other) => other.id !== event.id
    && isWebBooking(other)
    && other.status !== "cancelled"
    && other.transparency !== "transparent"
    && other.start?.dateTime
    && overlaps(guarded, { start: other.start.dateTime, end: other.end?.dateTime })
    && notAfter(other, event));
}

/*
  Con el turno ya en el calendario (recién creado o reconocido en un
  reintento): si otro que se le pisa llegó antes, este se borra y la persona
  elige otra hora. Si Google no responde a esa revisión, el turno queda: el
  choque es rarísimo, y así nadie recibe un error por un turno que sí quedó
  agendado y sin los correos. Si falla el borrado, el error sube (503) y un
  reintento vuelve a revisar y a borrar.
*/
async function keepUnlessBeaten(calendar, calendarId, event, guarded) {
  let rival;
  try {
    rival = await earlierRival(calendar, calendarId, event, guarded);
  } catch (error) {
    console.error("booking rival check failed", { code: error.code, status: error.status, reason: error.reason });
    return;
  }
  if (rival) {
    await calendar.deleteEvent(calendarId, event.id);
    throw new SlotTakenError();
  }
}

/*
  Devuelve { event, created }. created es false cuando el mismo envío ya había
  creado el turno (por ejemplo, se cortó la conexión antes de la respuesta):
  en ese caso no se vuelven a mandar los correos. gapMinutes es el margen que
  tiene que quedar libre antes y después del turno.
*/
async function reserveSlot({ calendar, calendarId, blockingCalendarIds, booking, bookedAt, gapMinutes = 0 }) {
  const guarded = withMargin(booking.slot, gapMinutes);
  const busy = await blockedIntervals(
    calendar,
    { calendarId, blockingCalendarIds },
    guarded.start,
    guarded.end
  );

  if (busy.some((interval) => overlaps(guarded, interval))) {
    const own = await findOwnEvent(calendar, calendarId, booking);
    if (own) {
      // Un reintento de un envío que se cortó antes de revisar si otro llegó primero.
      await keepUnlessBeaten(calendar, calendarId, own, guarded);
      return { event: own, created: false };
    }
    throw new SlotTakenError();
  }

  const cancelKey = crypto.randomBytes(18).toString("base64url");
  for (let suffix = 0; suffix < MAX_ID_SUFFIX; suffix += 1) {
    const id = eventIdFor(booking.slot, suffix);
    let event;
    try {
      event = await calendar.insertEvent(calendarId, buildEvent(id, booking, bookedAt, cancelKey));
    } catch (error) {
      if (error.status !== 409) {
        throw error;
      }
    }

    if (event) {
      // Por si otra persona eligió casi a la vez una hora que se pisa con esta y llegó primero.
      await keepUnlessBeaten(calendar, calendarId, event, guarded);
      return { event, created: true };
    }

    const existing = await calendar.getEvent(calendarId, id);
    if (occupiesSlot(existing, booking.slot)) {
      if (existing.extendedProperties?.private?.bookingKey === booking.idempotencyKey) {
        await keepUnlessBeaten(calendar, calendarId, existing, guarded);
        return { event: existing, created: false };
      }
      throw new SlotTakenError();
    }
    // Id ocupado por un turno cancelado o movido (fuera del horario o a todo el día): se prueba el siguiente.
  }

  throw new SlotTakenError();
}

// Lo que va en el enlace para anular: "id.clave".
function cancelToken(event) {
  return `${event.id}.${event.extendedProperties.private.cancelKey}`;
}

function sameKey(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/*
  Turno al que apunta un enlace para anular. state es:
  - "invalid": el enlace está mal, la clave no coincide o el turno ya empezó;
  - "inactive": el turno ya fue anulado o se pasó a todo el día;
  - "active": se puede anular (viene con el evento).
*/
async function findCancellableBooking(calendar, calendarId, token, now = new Date()) {
  const [eventId, key, extra] = typeof token === "string" && token.length <= 200 ? token.split(".") : [];
  // Los ids de Google solo usan a-v y 0-9.
  if (!/^[a-v0-9]{5,}$/.test(eventId || "") || !key || extra !== undefined) {
    return { state: "invalid" };
  }

  const event = await calendar.getEvent(calendarId, eventId);
  if (!event || event.status === "cancelled") {
    return { state: "inactive" };
  }
  if (!isWebBooking(event) || !sameKey(event.extendedProperties.private.cancelKey || "", key)) {
    return { state: "invalid" };
  }
  if (!event.start?.dateTime) {
    return { state: "inactive" };
  }
  if (Date.parse(event.start.dateTime) <= now.getTime()) {
    return { state: "invalid" };
  }
  return { state: "active", event };
}

module.exports = {
  MAX_ID_SUFFIX,
  OFFICE_ADDRESS,
  SlotTakenError,
  blockedIntervals,
  bookingService,
  bookingTitle,
  buildEvent,
  cancelToken,
  findCancellableBooking,
  eventIdFor,
  reserveSlot
};
