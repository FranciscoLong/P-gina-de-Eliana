const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { LIMITS, MESSAGES, checkEmail, checkName, checkPhone, fieldErrors, isEmail, suggestEmail } = require("../assets/fields.js");
const { validateBooking } = require("../api/_lib/booking");
const { validateContact } = require("../api/_lib/contact");

test("el correo acepta los signos que un correo puede tener", () => {
  for (const email of [
    "nombre@gmail.com",
    "maria_lopez@gmail.com",
    "juan-perez@empresa.com.uy",
    "a/b@empresa.com",
    "nombre+agenda@gmail.com",
    "o'neil@empresa.com",
    "ñandú@empresa.uy",
    "Nombre.Apellido@Hotmail.com",
    "  nombre@gmail.com  ",
    "x@mi-empresa.uy"
  ]) {
    assert.equal(isEmail(email), true, email);
  }
});

test("el correo frena lo que ningún correo puede llevar", () => {
  for (const email of [
    "cualquiera",
    "nombre@gmail",
    "nombre@@gmail.com",
    "nombre @gmail.com",
    "nombre@gmail..com",
    "nombre@gmail.com.",
    "nombre@gmail.c",
    "a@b.c",
    "<script>@x.yz",
    "nombre,@gmail.com",
    "nombre;@gmail.com",
    "\"nombre\"@gmail.com",
    "nombre@-gmail.com",
    "nombre@gmail-.com",
    ".nombre@gmail.com",
    "nombre.@gmail.com",
    "nom..bre@gmail.com",
    "@gmail.com",
    "nombre@",
    `${"a".repeat(65)}@gmail.com`
  ]) {
    assert.equal(isEmail(email), false, email);
  }
});

test("el correo vacío y el mal escrito tienen avisos distintos", () => {
  assert.deepEqual(checkEmail("  "), { message: MESSAGES.emailMissing, summary: "el correo", malformed: false });
  assert.deepEqual(checkEmail("nombre@gmail"), { message: MESSAGES.emailMalformed, summary: "un correo válido", malformed: true });
  assert.equal(checkEmail("nombre@gmail.com"), null);
});

test("sugiere corregir errores de tipeo en los correos comunes", () => {
  const cases = {
    "nombre@gmial.com": "nombre@gmail.com",
    "nombre@gamil.com": "nombre@gmail.com",
    "nombre@gmai.com": "nombre@gmail.com",
    "nombre@gmail.con": "nombre@gmail.com",
    "nombre@gmail.co": "nombre@gmail.com",
    "nombre@gmail.com.uy": "nombre@gmail.com",
    "nombre@hotmial.com": "nombre@hotmail.com",
    "nombre@hotmal.com": "nombre@hotmail.com",
    "nombre@outlok.com": "nombre@outlook.com",
    "nombre@yaho.com": "nombre@yahoo.com",
    "nombre@empresa.con": "nombre@empresa.com",
    "josé@gmail.com": "jose@gmail.com",
    "ñandú@hotmail.com": "nandu@hotmail.com",
    "Juan.Perez@GMIAL.com": "Juan.Perez@gmail.com"
  };
  for (const [typed, suggestion] of Object.entries(cases)) {
    assert.equal(suggestEmail(typed), suggestion, typed);
  }
});

test("no sugiere nada en correos reales que se parecen a los comunes", () => {
  for (const email of [
    "nombre@gmail.com",
    "Nombre@Gmail.com",
    "nombre@mail.com",
    "nombre@email.com",
    "nombre@ymail.com",
    "nombre@googlemail.com",
    "nombre@live.com",
    "nombre@hotmail.es",
    "nombre@hotmail.com.ar",
    "nombre@hotmail.cl",
    "nombre@outlook.es",
    "nombre@yahoo.com.ar",
    "nombre@adinet.com.uy",
    "nombre@montevideo.com.uy",
    "ñandú@empresa.uy",
    "nombre@empresa.co",
    "nombre@gmail"
  ]) {
    assert.equal(suggestEmail(email), null, email);
  }
});

test("el teléfono admite números de acá y de afuera, con espacios, +, guiones, puntos y paréntesis", () => {
  for (const phone of ["099 123 456", "099123456", "+598 99 123 456", "4552 1234", "099-123-456", "099.123.456", "(+54) 11 4321-5678"]) {
    assert.equal(checkPhone(phone), null, phone);
  }
});

test("el teléfono frena letras, menos de 8 números y más de 15", () => {
  assert.deepEqual(checkPhone(""), { message: MESSAGES.phoneShort, summary: "el teléfono", malformed: false });
  assert.deepEqual(checkPhone("099123"), { message: MESSAGES.phoneShort, summary: "un teléfono de al menos 8 números", malformed: true });
  assert.equal(checkPhone("abc12345678xyz").message, MESSAGES.phoneLetters);
  assert.equal(checkPhone("tel 099 123 456").message, MESSAGES.phoneLetters);
  assert.equal(checkPhone("099 123 456 / 4552 1234").message, MESSAGES.phoneLetters);
  assert.equal(checkPhone("0".repeat(25)).message, MESSAGES.phoneLong);
  assert.equal(checkPhone("099 123 456 4552 1234").message, MESSAGES.phoneLong);
});

test("el nombre pide al menos dos letras", () => {
  for (const name of ["", "A", "..", "12", "A."]) {
    assert.equal(checkName(name)?.message, MESSAGES.name, JSON.stringify(name));
  }
  for (const name of ["Ana", "Lú", "José Pérez"]) {
    assert.equal(checkName(name), null, name);
  }
});

test("fieldErrors junta los avisos solo de los campos con problema", () => {
  assert.deepEqual(fieldErrors({ name: "Ana", email: "ana@gmail" }), { email: MESSAGES.emailMalformed });
  assert.deepEqual(fieldErrors({ name: "Ana", email: "ana@gmail.com", phone: "099 123 456" }), {});
});

test("el servidor usa las mismas reglas y los mismos avisos que la página", () => {
  const booking = validateBooking({ name: "..", email: "nombre@gmail..com", phone: "abc12345678" }, new Date(), {
    durationMinutes: 45, minNoticeDays: 1, gapMinutes: 10, stepMinutes: 5
  });
  assert.equal(booking.errors.name, MESSAGES.name);
  assert.equal(booking.errors.email, MESSAGES.emailMalformed);
  assert.equal(booking.errors.phone, MESSAGES.phoneLetters);

  const contact = validateContact({ name: "12", email: "" });
  assert.equal(contact.errors.name, MESSAGES.name);
  assert.equal(contact.errors.email, MESSAGES.emailMissing);
});

test("los largos máximos de los campos en index.html son los de fields.js", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const maxlength = (id) => Number(html.match(new RegExp(`id="${id}"[^>]*maxlength="(\\d+)"`))[1]);
  for (const [id, limit] of [
    ["bookingName", LIMITS.name],
    ["bookingPhone", LIMITS.phone],
    ["bookingEmail", LIMITS.email],
    ["consultaName", LIMITS.name],
    ["consultaEmail", LIMITS.email]
  ]) {
    assert.equal(maxlength(id), limit, id);
  }
});

test("la página carga las reglas antes que main.js", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const fields = html.indexOf('src="assets/fields.js');
  const main = html.indexOf('src="assets/main.js');
  assert.ok(fields > 0 && fields < main);
  const script = fs.readFileSync(path.join(__dirname, "..", "assets", "main.js"), "utf8");
  assert.doesNotMatch(script, /@\[\^\\s@\]/, "main.js no debe tener su propia regla de correo");
});
