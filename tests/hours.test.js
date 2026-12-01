const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  SITE_HOURS,
  periodFor,
  sentence,
  rangeText,
  openingHours
} = require("../assets/hours.js");
const { SCHEDULES } = require("../api/_lib/booking.js");

test("la agenda toma sus tramos de assets/hours.js, la única fuente", () => {
  // Que los valores coincidan no alcanza: tiene que leerlos de ahí y no tener una copia propia.
  const source = fs.readFileSync(path.join(__dirname, "..", "api", "_lib", "booking.js"), "utf8");
  assert.match(source, /require\("\.\.\/\.\.\/assets\/hours\.js"\)/);
  assert.doesNotMatch(source, /\["\d{2}:\d{2}", "\d{2}:\d{2}"\]/, "booking.js tiene horarios escritos");
  assert.deepEqual(
    SCHEDULES.map(({ from, windows, withGap }) => ({ from, windows, withGap })),
    SITE_HOURS.map(({ from, windows, withGap }) => ({ from, windows, withGap }))
  );
  for (const period of SITE_HOURS) assert.equal(typeof period.withGap, "boolean", period.from);
});

test("los tramos de la agenda no cambian aunque se toque SITE_HOURS", () => {
  assert.ok(Object.isFrozen(SCHEDULES[0].windows) && Object.isFrozen(SCHEDULES[0].windows[0]));
  assert.notEqual(SCHEDULES[0].windows, SITE_HOURS[0].windows);
});

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

test("el horario es de 9:00 a 12:30 y de 15:00 a 19:00, con margen entre turnos", () => {
  // Hay un solo tramo y rige hacia atrás: cualquier fecha da este horario.
  for (const ymd of ["2026-10-07", "2026-12-01", "2027-06-15"]) {
    const period = periodFor(ymd);
    assert.deepEqual(period.windows, [["09:00", "12:30"], ["15:00", "19:00"]], ymd);
    assert.equal(period.withGap, true, ymd);
  }
});

/*
  Tramos de ejemplo: el horario de hoy tiene uno solo, pero el mecanismo
  queda para el próximo cambio con fecha (un cierre, un horario de verano).
*/
const SAMPLE = [
  { from: "2000-01-01", windows: [["09:00", "12:30"], ["15:00", "19:00"]], withGap: true },
  { from: "2027-03-01", windows: [["15:00", "19:00"]], withGap: false }
];

test("cada tramo rige desde su día hasta que empieza el siguiente", () => {
  assert.deepEqual(periodFor("2027-02-28", SAMPLE).windows, [["09:00", "12:30"], ["15:00", "19:00"]]);
  assert.deepEqual(periodFor("2027-03-01", SAMPLE).windows, [["15:00", "19:00"]]);
  assert.equal(periodFor("1999-12-31", SAMPLE), null);
});

test("la mañana es solo con agenda y la tarde, atención normal, con «hs»", () => {
  const current = periodFor("2026-12-01");
  assert.equal(
    sentence(current, "topbar"),
    "Lunes a viernes de 9:00 a 12:30 hs (solo con agenda) y de 15:00 a 19:00 hs (atención normal)"
  );
  assert.equal(
    sentence(current, "location"),
    "Lunes a viernes, de 9:00 a 12:30 hs (solo con agenda) y de 15:00 a 19:00 hs (atención normal)."
  );
  assert.equal(rangeText("09:00", "12:30", "solo con agenda"), "9:00 a 12:30 hs (solo con agenda)");
  // Un tramo sin aclaraciones no lleva paréntesis.
  assert.equal(sentence(SAMPLE[1], "topbar"), "Lunes a viernes de 15:00 a 19:00 hs");
  assert.equal(rangeText("15:00", "19:00"), "15:00 a 19:00 hs");
});

test("los datos para Google dan el horario sin vigencia mientras hay un solo tramo", () => {
  assert.deepEqual(openingHours(), [
    { "@type": "OpeningHoursSpecification", dayOfWeek: WEEKDAYS, opens: "09:00", closes: "12:30" },
    { "@type": "OpeningHoursSpecification", dayOfWeek: WEEKDAYS, opens: "15:00", closes: "19:00" }
  ]);
});

test("con varios tramos, los datos para Google dicen desde y hasta cuándo rige cada uno", () => {
  const spec = (fields) => ({ "@type": "OpeningHoursSpecification", dayOfWeek: WEEKDAYS, ...fields });
  assert.deepEqual(openingHours(SAMPLE), [
    spec({ opens: "09:00", closes: "12:30", validThrough: "2027-02-28" }),
    spec({ opens: "15:00", closes: "19:00", validThrough: "2027-02-28" }),
    spec({ opens: "15:00", closes: "19:00", validFrom: "2027-03-01" })
  ]);
});

test("los datos estructurados de index.html son los de assets/hours.js", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const data = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(([, text]) => JSON.parse(text))
    .filter((block) => "openingHoursSpecification" in block);
  assert.equal(data.length, 1);
  const expected = openingHours();
  assert.deepEqual(
    data[0].openingHoursSpecification,
    expected,
    `El horario de los datos estructurados no coincide con assets/hours.js. Pegá esto en index.html:\n"openingHoursSpecification": ${JSON.stringify(expected, null, 2)}`
  );
});

/*
  Traídas del PR #21. El aviso (notices-data.js) y el horario escrito en
  index.html para quien no tiene JavaScript son texto a mano: que no nombren
  una hora que la agenda no tiene.
*/
const allowedTimes = new Set(
  SITE_HOURS.flatMap(({ windows }) => windows.flat()).map((hhmm) => hhmm.replace(/^0/, ""))
);

test("el aviso solo nombra horas de apertura o cierre de la agenda", () => {
  const notices = fs.readFileSync(path.join(__dirname, "..", "assets", "notices-data.js"), "utf8");
  for (const [time] of notices.matchAll(/\b\d{1,2}:\d{2}\b/g)) {
    assert.ok(allowedTimes.has(time), `el aviso dice ${time}`);
  }
});

test("el horario escrito en index.html es el de algún tramo, con su formato", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const plain = (text) => text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const topbar = plain(html.match(/<span data-hours="topbar">([\s\S]*?)<\/span>/)[1]);
  const location = plain(html.match(/<li data-hours="location">\s*<span>Horario<\/span>([\s\S]*?)<\/li>/)[1]);
  const list = [...html.match(/<ul data-hours="list">([\s\S]*?)<\/ul>/)[1].matchAll(/<li>([\s\S]*?)<\/li>/g)]
    .map(([, text]) => plain(text));
  assert.ok(
    SITE_HOURS.some((period) =>
      topbar === sentence(period, "topbar") &&
      location === sentence(period, "location") &&
      JSON.stringify(list) === JSON.stringify(period.windows.map(([from, to], index) => rangeText(from, to, period.notes?.[index])))
    ),
    `franja: ${topbar} | Dónde encontrarnos: ${location} | pie: ${list.join(" / ")}`
  );
});
