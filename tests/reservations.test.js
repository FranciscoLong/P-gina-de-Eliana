const test = require("node:test");
const assert = require("node:assert/strict");

const {
  SlotTakenError,
  bookingService,
  cancelToken,
  eventIdFor,
  findCancellableBooking,
  reserveSlot
} = require("../api/_lib/reservations");

const SLOT = { start: "2026-10-07T09:30:00-03:00", end: "2026-10-07T10:15:00-03:00" };

function booking(key = "clave-de-prueba-0001", slot = SLOT) {
  return {
    service: "Sucesiones",
    slot,
    name: "Ana Pérez",
    email: "ana@example.com",
    phone: "099 123 456",
    details: "Consulta",
    idempotencyKey: key
  };
}

/*
  Calendario en memoria que imita a Google: el id de un evento borrado sigue
  ocupado, freeBusy ignora los cancelados, los de todo el día y los marcados
  como disponibles, una inserción con id repetido da 409 y cada evento nuevo
  lleva la hora en que se creó, al segundo como en Google (uno por evento, en
  orden). sameSecond crea todos en el mismo segundo; staleFreeBusy hace que
  freeBusy no vea los turnos nuevos, como cuando dos personas consultan antes
  de que exista ninguno.
*/
function fakeCalendar({ events = [], extraBusy = [], sameSecond = false, staleFreeBusy = false } = {}) {
  const store = new Map(events.map((event) => [event.id, event]));
  const calls = { inserts: 0, deletes: 0 };
  let clock = Date.parse("2026-10-05T10:00:00Z");
  const initial = new Set(store.keys());

  return {
    store,
    calls,
    async busyIntervals() {
      const own = [...store.values()]
        .filter((event) => !staleFreeBusy || initial.has(event.id))
        .filter((event) => event.status !== "cancelled" && event.start.dateTime && event.transparency !== "transparent")
        .map((event) => ({ start: event.start.dateTime, end: event.end.dateTime }));
      return own.concat(extraBusy);
    },
    async listEvents() {
      return { items: [...store.values()].filter((event) => event.status !== "cancelled") };
    },
    async insertEvent(_calendarId, event) {
      calls.inserts += 1;
      if (store.has(event.id)) {
        throw Object.assign(new Error("duplicate"), { status: 409 });
      }
      if (!sameSecond) clock += 1000;
      const created = {
        ...event,
        status: "confirmed",
        created: new Date(clock).toISOString(),
        htmlLink: `https://calendar/${event.id}`
      };
      store.set(event.id, created);
      return created;
    },
    async getEvent(_calendarId, id) {
      return store.get(id) || null;
    },
    async deleteEvent(_calendarId, id) {
      calls.deletes += 1;
      const existing = store.get(id);
      if (existing) store.set(id, { ...existing, status: "cancelled" });
    }
  };
}

function reserve(calendar, key, { slot = SLOT, gapMinutes = 10 } = {}) {
  return reserveSlot({
    calendar,
    calendarId: "eliana@example.com",
    blockingCalendarIds: ["eliana@example.com"],
    booking: booking(key, slot),
    bookedAt: "5/10/26 10:00",
    gapMinutes
  });
}

const active = (calendar) => [...calendar.store.values()].filter((event) => event.status !== "cancelled");

test("el id del evento solo usa caracteres base32hex", () => {
  assert.equal(eventIdFor(SLOT, 0), "turno202610070930v0");
  assert.match(eventIdFor(SLOT, 12), /^[a-v0-9]{5,1024}$/);
});

test("crea el evento con el trámite, los datos y la clave de idempotencia, sin invitados", async () => {
  const calendar = fakeCalendar();
  const { event, created } = await reserve(calendar);
  assert.equal(created, true);
  assert.equal(event.summary, "Turno: Sucesiones · Ana Pérez");
  // Privado lo rechaza Google con el permiso acotado de la cuenta de servicio.
  assert.equal(event.visibility, undefined);
  assert.equal(event.attendees, undefined);
  assert.match(event.description, /Teléfono: 099 123 456/);
  assert.equal(event.extendedProperties.private.bookingKey, "clave-de-prueba-0001");
});

test("un reintento del mismo envío devuelve el turno existente sin duplicarlo", async () => {
  const calendar = fakeCalendar();
  await reserve(calendar);
  const retry = await reserve(calendar);
  assert.equal(retry.created, false);
  assert.equal(calendar.store.size, 1);
});

test("otra persona no puede tomar un horario ya reservado", async () => {
  const calendar = fakeCalendar();
  await reserve(calendar, "primera-persona-0001");
  await assert.rejects(reserve(calendar, "segunda-persona-0002"), SlotTakenError);
});

test("dos confirmaciones simultáneas del mismo horario dejan un solo turno", async () => {
  const calendar = fakeCalendar();
  // Ambas pasan freeBusy antes de que exista el evento.
  const results = await Promise.allSettled([
    reserve(calendar, "primera-persona-0001"),
    reserve(calendar, "segunda-persona-0002")
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.ok(results.some((result) => result.reason instanceof SlotTakenError));
  assert.equal(calendar.store.size, 1);
});

test("dos personas que eligen casi a la vez horas que se pisan dejan un solo turno, el que llegó primero", async () => {
  const calendar = fakeCalendar();
  // 9:30 y 9:35 tienen ids distintos: el 409 de Google no las separa.
  const results = await Promise.allSettled([
    reserve(calendar, "primera-persona-0001"),
    reserve(calendar, "segunda-persona-0002", {
      slot: { start: "2026-10-07T09:35:00-03:00", end: "2026-10-07T10:20:00-03:00" }
    })
  ]);
  assert.equal(results[0].status, "fulfilled");
  assert.ok(results[1].reason instanceof SlotTakenError);
  assert.deepEqual(active(calendar).map((event) => event.id), ["turno202610070930v0"]);
  assert.equal(calendar.calls.deletes, 1);
});

test("dos turnos creados en el mismo segundo: el que revisa último cede, aunque su id sea menor", async () => {
  // A (9:45) revisa antes de que exista B (9:40) y se queda; B ve a A con la misma hora de creación.
  const calendar = fakeCalendar({ sameSecond: true, staleFreeBusy: true });
  await reserve(calendar, "primera-persona-0001", {
    slot: { start: "2026-10-07T09:45:00-03:00", end: "2026-10-07T10:30:00-03:00" }
  });
  await assert.rejects(reserve(calendar, "segunda-persona-0002", {
    slot: { start: "2026-10-07T09:40:00-03:00", end: "2026-10-07T10:25:00-03:00" }
  }), SlotTakenError);
  assert.deepEqual(active(calendar).map((event) => event.id), ["turno202610070945v0"]);
});

test("si los dos se ven en el mismo segundo ceden los dos: nunca quedan dos turnos que se pisan", async () => {
  const calendar = fakeCalendar({ sameSecond: true });
  const results = await Promise.allSettled([
    reserve(calendar, "primera-persona-0001"),
    reserve(calendar, "segunda-persona-0002", {
      slot: { start: "2026-10-07T09:35:00-03:00", end: "2026-10-07T10:20:00-03:00" }
    })
  ]);
  assert.ok(results.every((result) => result.reason instanceof SlotTakenError));
  assert.equal(active(calendar).length, 0);
});

test("si Google no responde a la revisión después de crear, el turno queda confirmado", async (t) => {
  t.mock.method(console, "error", () => {});
  const calendar = fakeCalendar();
  const list = calendar.listEvents;
  let lists = 0;
  // La primera consulta (antes de crear) anda; la de después falla.
  calendar.listEvents = async (...args) => {
    lists += 1;
    if (lists > 1) throw Object.assign(new Error("timeout"), { status: 503 });
    return list(...args);
  };
  const { created } = await reserve(calendar);
  assert.equal(created, true);
  assert.equal(active(calendar).length, 1);
});

test("un reintento de un turno que perdió la carrera no lo confirma: lo borra", async () => {
  // El envío de B se cortó después de crear el turno y antes de revisar; A ya tenía las 9:30.
  const web = (id, start, end, key, created) => ({
    id,
    status: "confirmed",
    created,
    start: { dateTime: start },
    end: { dateTime: end },
    extendedProperties: { private: { source: "web", bookingKey: key } }
  });
  const calendar = fakeCalendar({
    events: [
      web("turno202610070930v0", SLOT.start, SLOT.end, "primera-persona-0001", "2026-10-05T09:00:00.000Z"),
      web("turno202610070935v0", "2026-10-07T09:35:00-03:00", "2026-10-07T10:20:00-03:00", "segunda-persona-0002", "2026-10-05T09:00:01.000Z")
    ]
  });
  await assert.rejects(reserve(calendar, "segunda-persona-0002", {
    slot: { start: "2026-10-07T09:35:00-03:00", end: "2026-10-07T10:20:00-03:00" }
  }), SlotTakenError);
  assert.deepEqual(active(calendar).map((event) => event.id), ["turno202610070930v0"]);

  // El reintento de A, en cambio, se reconoce y queda.
  const retry = await reserve(calendar, "primera-persona-0001");
  assert.equal(retry.created, false);
});

test("dos turnos a menos del margen también se separan, y a 10 minutos justos quedan los dos", async () => {
  const tooClose = fakeCalendar();
  // 9:30–10:15 y 10:20: solo 5 minutos entre uno y otro.
  const close = await Promise.allSettled([
    reserve(tooClose, "primera-persona-0001"),
    reserve(tooClose, "segunda-persona-0002", {
      slot: { start: "2026-10-07T10:20:00-03:00", end: "2026-10-07T11:05:00-03:00" }
    })
  ]);
  assert.equal(close.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(active(tooClose).length, 1);

  const justRight = fakeCalendar();
  const apart = await Promise.allSettled([
    reserve(justRight, "primera-persona-0001"),
    reserve(justRight, "segunda-persona-0002", {
      slot: { start: "2026-10-07T10:25:00-03:00", end: "2026-10-07T11:10:00-03:00" }
    })
  ]);
  assert.ok(apart.every((result) => result.status === "fulfilled"));
  assert.equal(active(justRight).length, 2);
});

test("un turno que ya estaba deja libre recién 10 minutos después de que termina", async () => {
  const calendar = fakeCalendar();
  await reserve(calendar, "primera-persona-0001");
  // El de las 9:30 termina 10:15: 10:20 no, 10:25 sí.
  await assert.rejects(reserve(calendar, "segunda-persona-0002", {
    slot: { start: "2026-10-07T10:20:00-03:00", end: "2026-10-07T11:05:00-03:00" }
  }), SlotTakenError);
  const { created } = await reserve(calendar, "tercera-persona-0003", {
    slot: { start: "2026-10-07T10:25:00-03:00", end: "2026-10-07T11:10:00-03:00" }
  });
  assert.equal(created, true);
});

test("un evento ajeno superpuesto bloquea el horario", async () => {
  const calendar = fakeCalendar({
    extraBusy: [{ start: "2026-10-07T12:00:00Z", end: "2026-10-07T13:00:00Z" }]
  });
  await assert.rejects(reserve(calendar), SlotTakenError);
  assert.equal(calendar.calls.inserts, 0);
});

test("si Eliana canceló el turno anterior, el horario se vuelve a reservar con otro id", async () => {
  const calendar = fakeCalendar({
    events: [{
      id: "turno202610070930v0",
      status: "cancelled",
      start: { dateTime: SLOT.start },
      end: { dateTime: SLOT.end }
    }]
  });
  const { event } = await reserve(calendar);
  assert.equal(event.id, "turno202610070930v1");
});

test("si Eliana movió el turno anterior a otro horario, este queda libre", async () => {
  const calendar = fakeCalendar({
    events: [{
      id: "turno202610070930v0",
      status: "confirmed",
      start: { dateTime: "2026-10-08T15:00:00-03:00" },
      end: { dateTime: "2026-10-08T15:45:00-03:00" }
    }]
  });
  const { event } = await reserve(calendar);
  assert.equal(event.id, "turno202610070930v1");
});

test("un error de Google que no es conflicto se propaga sin reintentos", async () => {
  const calendar = fakeCalendar();
  calendar.insertEvent = async () => {
    throw Object.assign(new Error("quota"), { status: 403 });
  };
  await assert.rejects(reserve(calendar), (error) => error.status === 403);
});

function allDay(id, date, extra = {}) {
  const next = new Date(`${date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return {
    id,
    status: "confirmed",
    transparency: "transparent",
    start: { date },
    end: { date: next.toISOString().slice(0, 10) },
    ...extra
  };
}

test("un evento de todo el día bloquea el día aunque Google lo marque como disponible", async () => {
  const calendar = fakeCalendar({ events: [allDay("ausencia", "2026-10-07")] });
  await assert.rejects(reserve(calendar), SlotTakenError);
  assert.equal(calendar.calls.inserts, 0);
});

test("si Eliana pasa un turno a todo el día, ese día deja de ofrecerse", async () => {
  const calendar = fakeCalendar({ events: [allDay("turno202610070930v0", "2026-10-07")] });
  await assert.rejects(reserve(calendar), SlotTakenError);
});

test("cumpleaños, ubicación de trabajo e invitaciones rechazadas de todo el día no bloquean", async () => {
  const calendar = fakeCalendar({
    events: [
      allDay("cumple", "2026-10-07", { eventType: "birthday" }),
      allDay("oficina", "2026-10-07", { eventType: "workingLocation" }),
      allDay("invitacion", "2026-10-07", { attendees: [{ self: true, responseStatus: "declined" }] })
    ]
  });
  const { created } = await reserve(calendar);
  assert.equal(created, true);
});

test("un evento con horario marcado como disponible no bloquea", async () => {
  const calendar = fakeCalendar({
    events: [{
      id: "recordatorio",
      status: "confirmed",
      transparency: "transparent",
      start: { dateTime: SLOT.start },
      end: { dateTime: SLOT.end }
    }]
  });
  const { created } = await reserve(calendar);
  assert.equal(created, true);
});

test("un evento de todo el día de otra fecha no bloquea", async () => {
  const calendar = fakeCalendar({ events: [allDay("ayer", "2026-10-06"), allDay("manana", "2026-10-08")] });
  const { created } = await reserve(calendar);
  assert.equal(created, true);
});

test("el evento guarda el trámite y una clave aleatoria para el enlace de anular", async () => {
  const { event } = await reserve(fakeCalendar());
  assert.equal(event.extendedProperties.private.service, "Sucesiones");
  assert.match(event.extendedProperties.private.cancelKey, /^[A-Za-z0-9_-]{24}$/);
  assert.equal(cancelToken(event), `${event.id}.${event.extendedProperties.private.cancelKey}`);
  assert.equal(bookingService(event), "Sucesiones");
  assert.equal(bookingService({ summary: "Turno: Poderes · Ana" }), "Poderes");
});

const BEFORE = new Date("2026-10-06T12:00:00-03:00");

test("el enlace encuentra el turno solo con su clave y antes de que empiece", async () => {
  const calendar = fakeCalendar();
  const { event } = await reserve(calendar);
  const token = cancelToken(event);

  assert.equal((await findCancellableBooking(calendar, "cal", token, BEFORE)).state, "active");
  assert.equal((await findCancellableBooking(calendar, "cal", `${event.id}.otra-clave`, BEFORE)).state, "invalid");
  assert.equal((await findCancellableBooking(calendar, "cal", token, new Date(SLOT.start))).state, "invalid");
  for (const malformed of [undefined, "", "sin-punto", `${token}.extra`, "IDMAYUSC.clave", "x".repeat(300)]) {
    assert.equal((await findCancellableBooking(calendar, "cal", malformed, BEFORE)).state, "invalid", malformed);
  }
});

test("un turno anulado o pasado a todo el día ya no se puede anular", async () => {
  const calendar = fakeCalendar();
  const { event } = await reserve(calendar);
  const token = cancelToken(event);

  calendar.store.set(event.id, { ...event, start: { date: "2026-10-07" }, end: { date: "2026-10-08" } });
  assert.equal((await findCancellableBooking(calendar, "cal", token, BEFORE)).state, "inactive");

  calendar.store.set(event.id, { ...event, status: "cancelled" });
  assert.equal((await findCancellableBooking(calendar, "cal", token, BEFORE)).state, "inactive");
});

test("un evento que no es de la página no se puede anular aunque se adivine el id", async () => {
  const calendar = fakeCalendar({
    events: [{ id: "turno202610070930v0", status: "confirmed", start: { dateTime: SLOT.start }, end: { dateTime: SLOT.end } }]
  });
  assert.equal((await findCancellableBooking(calendar, "cal", "turno202610070930v0.clave", BEFORE)).state, "invalid");
});
