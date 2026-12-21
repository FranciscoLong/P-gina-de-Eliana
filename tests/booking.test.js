const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  HORIZON_DAYS,
  SERVICES,
  bookableDays,
  findBookableSlot,
  isFree,
  overlaps,
  readRules,
  slotsForDate,
  validateBooking
} = require("../api/_lib/booking");

const RULES = { durationMinutes: 45, minNoticeDays: 1, gapMinutes: 10, stepMinutes: 5 };
// Lunes 7 de diciembre de 2026, 10:00 en Montevideo.
const NOW = new Date("2026-12-07T10:00:00-03:00");

function validInput(overrides = {}) {
  return {
    service: "Sucesiones",
    start: "2026-12-09T09:00:00-03:00",
    name: "Ana Pérez",
    email: "ANA@EXAMPLE.COM",
    phone: "099 123 456",
    details: "Hola Eliana, soy Ana y quisiera consultar por una sucesión.",
    consent: true,
    idempotencyKey: "abcdefghijklmnop",
    ...overrides
  };
}

const hhmm = (slots) => slots.map((slot) => slot.start.slice(11, 16));

test("se puede elegir cada 5 minutos y el turno termina antes del cierre de cada franja", () => {
  const starts = hhmm(slotsForDate("2026-12-09", RULES));
  assert.deepEqual(starts.slice(0, 4), ["09:00", "09:05", "09:10", "09:15"]);
  assert.ok(starts.includes("09:40"));
  // 11:45 + 45 minutos = 12:30, el cierre; 11:50 ya no entra.
  assert.equal(starts[starts.indexOf("11:45") + 1], "15:00");
  assert.equal(starts.at(-1), "18:15");
  assert.equal(starts.length, 34 + 40);
  assert.equal(findBookableSlot("2026-12-09T09:40:00-03:00", NOW, RULES)?.end, "2026-12-09T10:25:00-03:00");
});

test("cada cuánto se elige se cambia con BOOKING_STEP_MINUTES", () => {
  const rules = readRules({ BOOKING_STEP_MINUTES: "15" });
  assert.deepEqual(hhmm(slotsForDate("2026-12-09", rules)).slice(0, 4), ["09:00", "09:15", "09:30", "09:45"]);
  assert.throws(() => readRules({ BOOKING_STEP_MINUTES: "0" }), { code: "INVALID_CONFIG" });
});

test("no se acepta una hora fuera de los 5 minutos ni un turno que pasa el cierre", () => {
  assert.equal(findBookableSlot("2026-12-09T09:42:00-03:00", NOW, RULES), null);
  assert.equal(findBookableSlot("2026-12-09T11:50:00-03:00", NOW, RULES), null);
  assert.equal(findBookableSlot("2026-12-09T18:20:00-03:00", NOW, RULES), null);
  assert.equal(findBookableSlot("2026-12-09T08:55:00-03:00", NOW, RULES), null);
});

test("entre un turno y el siguiente quedan 10 minutos, no 10 de cada lado", () => {
  // Turno de 9:40 a 10:25.
  const busy = [{ start: "2026-12-09T09:40:00-03:00", end: "2026-12-09T10:25:00-03:00" }];
  const free = hhmm(slotsForDate("2026-12-09", RULES).filter((slot) => isFree(slot, busy, 10)));
  // Después: desde las 10:35. Antes: el turno tiene que terminar 9:30, y desde las 9:00 no entra ninguno.
  assert.equal(free[0], "10:35");
  assert.equal(free.includes("10:30"), false);

  const later = [{ start: "2026-12-09T10:40:00-03:00", end: "2026-12-09T11:25:00-03:00" }];
  const before = hhmm(slotsForDate("2026-12-09", RULES).filter((slot) => isFree(slot, later, 10)));
  // 9:45 termina 10:30: justo 10 minutos antes del de las 10:40. 9:50 ya no.
  assert.equal(before.includes("09:45"), true);
  assert.equal(before.includes("09:50"), false);
});

test("el margen se cambia con BOOKING_GAP_MINUTES y 0 deja los turnos seguidos", () => {
  const busy = [{ start: "2026-12-09T09:40:00-03:00", end: "2026-12-09T10:25:00-03:00" }];
  const firstAfter = (gap) => hhmm(slotsForDate("2026-12-09", RULES)
    .filter((slot) => isFree(slot, busy, readRules({ BOOKING_GAP_MINUTES: gap }).gapMinutes)))[0];
  assert.equal(firstAfter("15"), "10:40");
  assert.equal(firstAfter("0"), "10:25");
});

test("sábados y domingos no tienen horarios", () => {
  assert.deepEqual(slotsForDate("2026-10-10", RULES), []);
  assert.deepEqual(slotsForDate("2026-10-11", RULES), []);
});

test("se agenda desde mañana a cualquier hora, y nunca para el mismo día", () => {
  // Lunes 7 a las 23:50: el martes arranca a las 9:00.
  const lateNight = bookableDays(new Date("2026-12-07T23:50:00-03:00"), RULES);
  assert.equal(lateNight[0].slots[0].start, "2026-12-08T09:00:00-03:00");
  // Lunes 7 a las 10:00: el lunes no aparece aunque le queden horas por delante.
  assert.equal(bookableDays(NOW, RULES)[0].date, "2026-12-08");
  assert.equal(findBookableSlot("2026-12-07T15:00:00-03:00", NOW, RULES), null);
});

test("un viernes a la noche, lo primero es el lunes a las 9:00", () => {
  const days = bookableDays(new Date("2026-12-11T21:00:00-03:00"), RULES);
  assert.equal(days[0].slots[0].start, "2026-12-14T09:00:00-03:00");
});

test("la anticipación se cambia con BOOKING_MIN_NOTICE_DAYS", () => {
  const rules = readRules({ BOOKING_MIN_NOTICE_DAYS: "2" });
  assert.equal(rules.minNoticeDays, 2);
  assert.equal(bookableDays(NOW, rules)[0].slots[0].start, "2026-12-09T09:00:00-03:00");
  // Con 0 se puede el mismo día, pero solo con horas que todavía no empezaron.
  const sameDay = bookableDays(NOW, readRules({ BOOKING_MIN_NOTICE_DAYS: "0" }));
  assert.equal(sameDay[0].slots[0].start, "2026-12-07T10:05:00-03:00");
  assert.deepEqual(readRules({}), { durationMinutes: 45, minNoticeDays: 1, gapMinutes: 10, stepMinutes: 5 });
});

test("un valor de configuración inválido apaga la agenda en vez de adivinar", () => {
  assert.throws(() => readRules({ BOOKING_MIN_NOTICE_DAYS: "1d" }), { code: "INVALID_CONFIG" });
  assert.throws(() => readRules({ BOOKING_DURATION_MINUTES: "0" }), { code: "INVALID_CONFIG" });
  assert.throws(() => readRules({ BOOKING_GAP_MINUTES: "10m" }), { code: "INVALID_CONFIG" });
});

test("el horizonte llega exactamente hasta el día 45", () => {
  const days = bookableDays(NOW, RULES);
  assert.equal(days.at(-1).date, "2027-01-21");
  assert.equal(HORIZON_DAYS, 45);
  assert.equal(findBookableSlot("2027-01-21T15:00:00-03:00", NOW, RULES)?.start, "2027-01-21T15:00:00-03:00");
  assert.equal(findBookableSlot("2027-01-22T15:00:00-03:00", NOW, RULES), null);
});

test("detecta superposición parcial y respeta los bordes exactos", () => {
  const slot = { start: "2026-10-07T09:30:00-03:00", end: "2026-10-07T10:15:00-03:00" };
  assert.equal(overlaps(slot, { start: "2026-10-07T12:00:00Z", end: "2026-10-07T12:31:00Z" }), true);
  assert.equal(overlaps(slot, { start: "2026-10-07T13:15:00Z", end: "2026-10-07T14:00:00Z" }), false);
  assert.equal(overlaps(slot, { start: "2026-10-07T11:00:00Z", end: "2026-10-07T12:30:00Z" }), false);
});

test("valida y normaliza una reserva correcta", () => {
  const checked = validateBooking(validInput(), NOW, RULES);
  assert.equal(checked.valid, true);
  assert.equal(checked.value.email, "ana@example.com");
  assert.deepEqual(checked.value.slot, {
    start: "2026-12-09T09:00:00-03:00",
    end: "2026-12-09T09:45:00-03:00"
  });
});

test("rechaza trámites fuera de la lista y horarios fuera de los 5 minutos o para el mismo día", () => {
  assert.equal(validateBooking(validInput({ service: "Otro" }), NOW, RULES).errors.service !== undefined, true);
  assert.ok(validateBooking(validInput({ start: "2026-12-09T09:47:00-03:00" }), NOW, RULES).errors.start);
  assert.ok(validateBooking(validInput({ start: "2026-12-07T15:00:00-03:00" }), NOW, RULES).errors.start);
  assert.equal(validateBooking(validInput({ start: "2026-12-08T09:00:00-03:00" }), NOW, RULES).valid, true);
});

test("exige consentimiento, teléfono con al menos 8 dígitos y explicación de hasta 400 caracteres", () => {
  const checked = validateBooking(validInput({ consent: "true", phone: "123", details: "a".repeat(401) }), NOW, RULES);
  assert.deepEqual(Object.keys(checked.errors).sort(), ["consent", "details", "phone"]);
  assert.equal(validateBooking(validInput({ details: "a".repeat(400) }), NOW, RULES).valid, true);
});

test("los saltos de línea solo se conservan en la consulta", () => {
  const checked = validateBooking(validInput({ name: "Ana\nPérez", details: "Línea 1\nLínea 2" }), NOW, RULES);
  assert.equal(checked.value.name, "Ana Pérez");
  assert.equal(checked.value.details, "Línea 1\nLínea 2");
});

test("la lista de trámites del servidor coincide con los enlaces de Servicios", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const fromHtml = [...html.matchAll(/data-service="([^"]+)"/g)].map((match) => match[1]);
  // «Otra consulta notarial» (en Otros trámites) usa el trámite general, «Consulta notarial».
  assert.deepEqual([...new Set(fromHtml)].sort(), [...SERVICES].sort());
});
