"use strict";

/*
  Reglas de la agenda en línea. El servidor es el único que decide qué
  horarios se ofrecen y cuáles se aceptan: el navegador solo muestra lo que
  devuelve /api/availability.

  La persona elige la hora: dentro de cada franja, cualquier inicio cada
  BOOKING_STEP_MINUTES cuyo turno termine antes del cierre y que deje el
  margen libre antes y después de lo que ya está en el calendario. El margen
  es uno solo entre turno y turno: si uno termina 10:25, el siguiente puede
  empezar 10:35 (no se suman los dos lados).

  Cuatro reglas se cambian sin tocar código, con variables de entorno de
  Vercel (después hay que volver a desplegar para que tomen efecto):

  - BOOKING_MIN_NOTICE_DAYS: desde cuántos días después de hoy se puede
    agendar. 1 (por defecto) es desde mañana a cualquier hora y nunca para
    el mismo día; 0 permite el mismo día, con horarios que todavía no
    empezaron.
  - BOOKING_DURATION_MINUTES: duración de cada turno, en minutos.
  - BOOKING_GAP_MINUTES: margen entre turno y turno, en minutos, en los
    tramos de SCHEDULES que lo usan.
  - BOOKING_STEP_MINUTES: cada cuántos minutos se puede elegir la hora.

  Si la variable no existe se usa el valor por defecto. Si existe pero no es un
  entero válido, la agenda se apaga (503) y el error queda en los logs: es
  preferible a ofrecer horarios con una regla que nadie eligió.
*/

const TIME_ZONE = "America/Montevideo";
// Uruguay no usa horario de verano desde 2015: el desfase es fijo.
const UTC_OFFSET = "-03:00";
const HORIZON_DAYS = 45;
/*
  Horario de la agenda por tramos de fechas. La fuente es una sola,
  SITE_HOURS en assets/hours.js (un archivo público: el horario no es
  secreto). Ojo: si ese archivo no carga en Node, la agenda entera da error;
  las pruebas lo cargan, así que node --test lo detecta antes de publicar: de ahí salen también el horario que muestra
  la página y el de los datos para Google, así que se cambia en un solo lugar.
  Cada tramo rige desde su día (fecha de Uruguay) hasta que empieza el
  siguiente; withGap dice si entre turno y turno queda BOOKING_GAP_MINUTES.
*/
const { SITE_HOURS } = require("../../assets/hours.js");
/*
  Las reglas y los avisos de nombre, correo y teléfono están en
  assets/fields.js, el mismo archivo que usa la página: así la página y el
  servidor revisan lo mismo. Las pruebas lo cargan, igual que hours.js.
*/
const SiteFields = require("../../assets/fields.js");

// Copia congelada a fondo: lo que alguien cambie en SITE_HOURS en ejecución no toca la agenda.
const SCHEDULES = Object.freeze(
  SITE_HOURS.map(({ from, windows, withGap }) =>
    Object.freeze({
      from,
      windows: Object.freeze(windows.map((window) => Object.freeze([...window]))),
      withGap
    })
  )
);
const DEFAULT_MIN_NOTICE_DAYS = 1;
const DEFAULT_DURATION_MINUTES = 45;
const DEFAULT_GAP_MINUTES = 10;
const DEFAULT_STEP_MINUTES = 5;
const DEFAULT_SERVICE = "Consulta notarial";

// Debe coincidir con los data-service de index.html (lo verifica una prueba).
const SERVICES = Object.freeze([
  DEFAULT_SERVICE,
  "Compromiso de compraventa",
  "Título automotor",
  "Carta Poder",
  "Prenda",
  "Leasing",
  "Promesas y cesiones",
  "Compraventas y estudio de antecedentes",
  "Hipotecas y/o Cancelación",
  "Arrendamientos y garantías",
  "Sucesiones",
  "Testamentos",
  "Particiones",
  "Cesión de Derechos Hereditarios",
  "Certificación de firmas",
  "Certificación de situaciones jurídicas",
  "Poderes",
  "Declaraciones juradas",
  "Minuta notarial BPS",
  "Constitución de sociedades",
  "Contratos civiles y comerciales",
  "Certificados y documentación societaria",
  "Trámites ante organismos públicos y/o privados",
  "Tasaciones"
]);

const LIMITS = Object.freeze({ ...SiteFields.LIMITS, details: 400 });

function readWholeNumber(env, key, fallback, max) {
  const raw = env[key];
  if (raw === undefined || raw === "") {
    return fallback;
  }

  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > max) {
    const error = new Error(`${key} debe ser un entero entre 0 y ${max}.`);
    error.code = "INVALID_CONFIG";
    throw error;
  }
  return value;
}

function readPositive(env, key, fallback, max) {
  const value = readWholeNumber(env, key, fallback, max);
  if (value === 0) {
    const error = new Error(`${key} no puede ser 0.`);
    error.code = "INVALID_CONFIG";
    throw error;
  }
  return value;
}

function readRules(env = process.env) {
  return {
    durationMinutes: readPositive(env, "BOOKING_DURATION_MINUTES", DEFAULT_DURATION_MINUTES, 180),
    minNoticeDays: readWholeNumber(env, "BOOKING_MIN_NOTICE_DAYS", DEFAULT_MIN_NOTICE_DAYS, HORIZON_DAYS),
    gapMinutes: readWholeNumber(env, "BOOKING_GAP_MINUTES", DEFAULT_GAP_MINUTES, 120),
    stepMinutes: readPositive(env, "BOOKING_STEP_MINUTES", DEFAULT_STEP_MINUTES, 60)
  };
}

function todayInMontevideo(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
}

function addDays(ymd, days) {
  const date = new Date(`${ymd}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function isWeekday(ymd) {
  const day = new Date(`${ymd}T12:00:00Z`).getUTCDay();
  return day >= 1 && day <= 5;
}

function toMinutes(hhmm) {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
}

function toHhmm(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function scheduleFor(ymd) {
  return SCHEDULES.findLast((schedule) => schedule.from <= ymd);
}

// Margen del día: el de las reglas, salvo en un tramo que no lo usa.
function gapMinutesFor(ymd, rules) {
  return scheduleFor(ymd).withGap ? rules.gapMinutes : 0;
}

// Todos los inicios posibles del día, cada stepMinutes, con el turno entero dentro de su franja.
function slotsForDate(ymd, rules) {
  if (!isWeekday(ymd)) {
    return [];
  }

  const slots = [];
  for (const [open, close] of scheduleFor(ymd).windows) {
    const last = toMinutes(close);
    for (let minute = toMinutes(open); minute + rules.durationMinutes <= last; minute += rules.stepMinutes) {
      slots.push({
        start: `${ymd}T${toHhmm(minute)}:00${UTC_OFFSET}`,
        end: `${ymd}T${toHhmm(minute + rules.durationMinutes)}:00${UTC_OFFSET}`
      });
    }
  }
  return slots;
}

/*
  Días y horarios que se pueden ofrecer ahora: desde minNoticeDays días
  después de hoy (fecha de Uruguay) hasta el horizonte, y nunca un horario que
  ya empezó. Los días sin ningún horario no se devuelven.
*/
function bookableDays(now, rules) {
  const today = todayInMontevideo(now);
  const days = [];

  for (let offset = rules.minNoticeDays; offset <= HORIZON_DAYS; offset += 1) {
    const date = addDays(today, offset);
    const slots = slotsForDate(date, rules).filter((slot) => Date.parse(slot.start) > now.getTime());
    if (slots.length) {
      days.push({ date, slots });
    }
  }
  return days;
}

function findBookableSlot(start, now, rules) {
  if (typeof start !== "string") {
    return null;
  }

  for (const day of bookableDays(now, rules)) {
    const slot = day.slots.find((candidate) => candidate.start === start);
    if (slot) {
      return slot;
    }
  }
  return null;
}

function overlaps(slot, busy) {
  return Date.parse(slot.start) < Date.parse(busy.end) && Date.parse(busy.start) < Date.parse(slot.end);
}

// El turno con su margen a cada lado: lo que tiene que estar libre para darlo.
function withMargin(slot, gapMinutes) {
  return {
    start: new Date(Date.parse(slot.start) - gapMinutes * 60000).toISOString(),
    end: new Date(Date.parse(slot.end) + gapMinutes * 60000).toISOString()
  };
}

/*
  Un horario está libre si nada del calendario se le acerca a menos del
  margen. Con 10 minutos y un turno hasta las 10:25, 10:35 está libre y 10:30
  no: el margen que separa dos turnos es uno solo.
*/
function isFree(slot, busy, gapMinutes) {
  const guarded = withMargin(slot, gapMinutes);
  return !busy.some((interval) => overlaps(guarded, interval));
}

// Solo la consulta admite saltos de línea; en los demás campos cualquier control pasa a espacio.
function cleanText(value, max, { multiline = false } = {}) {
  if (typeof value !== "string") {
    return "";
  }
  const controls = multiline ? /[\u0000-\u0008\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g;
  return value.replace(controls, " ").trim().slice(0, max);
}

function validateBooking(input, now, rules) {
  const value = input && typeof input === "object" ? input : {};
  const errors = {};
  const service = cleanText(value.service, 120);
  const name = cleanText(value.name, LIMITS.name);
  const email = cleanText(value.email, LIMITS.email).toLowerCase();
  const phone = cleanText(value.phone, LIMITS.phone);
  const details = cleanText(value.details, LIMITS.details + 1, { multiline: true });
  const idempotencyKey = cleanText(value.idempotencyKey, 128);
  const slot = findBookableSlot(value.start, now, rules);

  if (!SERVICES.includes(service)) errors.service = "Elegí el motivo de la consulta.";
  if (!slot) errors.start = "Ese horario ya no se puede agendar. Elegí otro.";
  const nameProblem = SiteFields.checkName(name);
  const emailProblem = SiteFields.checkEmail(email);
  const phoneProblem = SiteFields.checkPhone(phone);
  if (nameProblem) errors.name = nameProblem.message;
  if (emailProblem) errors.email = emailProblem.message;
  if (phoneProblem) errors.phone = phoneProblem.message;
  if (!details) errors.details = "Contanos brevemente qué necesitás consultar.";
  else if (details.length > LIMITS.details) {
    errors.details = `La explicación no puede superar los ${LIMITS.details} caracteres.`;
  }
  if (value.consent !== true) errors.consent = "Necesitamos tu consentimiento para agendar el turno.";
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)) {
    errors.idempotencyKey = "No se pudo agendar el turno. Volvé a intentar.";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    value: { service, slot, name, email, phone, details, idempotencyKey }
  };
}

module.exports = {
  DEFAULT_MIN_NOTICE_DAYS,
  DEFAULT_DURATION_MINUTES,
  DEFAULT_GAP_MINUTES,
  DEFAULT_STEP_MINUTES,
  DEFAULT_SERVICE,
  HORIZON_DAYS,
  LIMITS,
  SCHEDULES,
  SERVICES,
  TIME_ZONE,
  UTC_OFFSET,
  addDays,
  bookableDays,
  cleanText,
  findBookableSlot,
  gapMinutesFor,
  isFree,
  overlaps,
  readRules,
  slotsForDate,
  todayInMontevideo,
  validateBooking,
  withMargin
};
