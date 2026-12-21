/*
  CAMPOS DE LOS FORMULARIOS
  Las reglas y los avisos de nombre, correo y teléfono, en un solo lugar. Los
  usan la página (agenda y consultas) y el servidor (api/_lib/booking.js y
  api/_lib/contact.js), así que revisan lo mismo y lo dicen con las mismas
  palabras. Si se cambia una regla o un aviso, se cambia acá.

  Cada revisión devuelve null si el dato está bien o un problema:
  { message: el aviso junto al campo,
    summary: cómo se nombra en "Para confirmar falta: …",
    malformed: true si está escrito pero mal (se avisa al salir del campo) }.
*/
(function initializeSiteFields(root, factory) {
  const fields = factory();

  if (typeof module === "object" && module.exports) {
    module.exports = fields;
    return;
  }

  root.SiteFields = fields;
})(typeof globalThis !== "undefined" ? globalThis : this, () => {
  const LIMITS = Object.freeze({ name: 120, email: 254, phone: 40 });

  const MESSAGES = Object.freeze({
    name: "Escribí tu nombre y apellido.",
    emailMissing: "Escribí tu correo.",
    emailMalformed: "Revisá el correo, parece incompleto (por ejemplo, nombre@gmail.com).",
    emailNoDomain: "Revisá lo que va después de la @: esa dirección de correo no existe.",
    phoneShort: "Escribí un teléfono de al menos 8 números.",
    phoneLetters: "El teléfono va solo con números.",
    phoneLong: "Revisá el teléfono, tiene demasiados números."
  });

  const problem = (message, summary, malformed = false) => ({ message, summary, malformed });

  // NOMBRE: al menos dos letras; "..", "12" o una sola inicial no alcanzan.
  function checkName(value) {
    const letters = String(value || "").match(/\p{L}/gu) || [];
    return letters.length >= 2 ? null : problem(MESSAGES.name, "tu nombre");
  }

  /*
    CORREO. Es permisivo con lo que va antes de la @: acepta _, -, /, +, ñ y
    los demás signos que un correo puede tener. Frena solo lo que ningún
    correo puede llevar: espacios, otra @, < > ( ) [ ] \ , ; : y comillas,
    o un punto al principio, al final o dos seguidos.
    Después de la @, partes separadas por puntos, de letras, números y
    guiones (sin guion en las puntas), y la última de 2 letras o más
    (.com, .uy). Que ese dominio exista lo revisa el servidor
    (api/_lib/email-domain.js): desde acá no se puede saber.
  */
  const LOCAL_FORBIDDEN = /[\s@<>()[\]\\,;:"]/u;
  const DOMAIN_LABEL = /^[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?$/u;
  const TOP_LEVEL = /^(?:\p{L}{2,63}|xn--[a-z0-9-]{1,59})$/iu;

  // Las dos partes de un correo bien escrito, { local, domain }, o null.
  function parseEmail(value) {
    const email = String(value || "").trim();
    const parts = email.split("@");
    if (parts.length !== 2 || email.length > LIMITS.email) return null;
    const [local, domain] = parts;
    if (!local || local.length > 64 || LOCAL_FORBIDDEN.test(local)) return null;
    if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return null;
    const labels = domain.split(".");
    const valid = labels.length >= 2
      && labels.every((label) => DOMAIN_LABEL.test(label))
      && TOP_LEVEL.test(labels[labels.length - 1]);
    return valid ? { local, domain } : null;
  }

  const isEmail = (value) => parseEmail(value) !== null;

  function checkEmail(value) {
    if (!String(value || "").trim()) return problem(MESSAGES.emailMissing, "el correo");
    return isEmail(value) ? null : problem(MESSAGES.emailMalformed, "un correo válido", true);
  }

  /*
    SUGERENCIA DE CORREO: "¿Quisiste decir nombre@gmail.com?". No frena el
    envío, solo ofrece corregir errores de tipeo en los correos más comunes:
    gmial, hotmial u outlok; .con en lugar de .com; gmail con otra
    terminación (Gmail es siempre gmail.com), y tildes o ñ antes de la @ en
    los que no las admiten.
  */
  const PROVIDERS = ["gmail", "hotmail", "outlook", "yahoo", "icloud"];
  // Correos reales que se parecen a los de arriba: nunca se corrigen.
  const KNOWN_NAMES = new Set(["mail", "email", "ymail", "gmx", "googlemail", "live", "aol", "me", "msn", "proton", "protonmail"]);
  const COM_TYPOS = new Set(["con", "cmo", "ocm", "vom", "xom", "cpm", "comm", "coom", "cm", "om"]);
  const ASCII_ONLY = new Set([...PROVIDERS, "live"]);

  // Cuántas letras hay que cambiar, agregar, sacar o dar vuelta para pasar de una palabra a otra.
  function distance(a, b) {
    const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j += 1) rows[0][j] = j;
    for (let i = 1; i <= a.length; i += 1) {
      for (let j = 1; j <= b.length; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
        }
      }
    }
    return rows[a.length][b.length];
  }

  function closestProvider(name) {
    if (PROVIDERS.includes(name) || KNOWN_NAMES.has(name)) return name;
    const close = PROVIDERS.filter((provider) => distance(name, provider) <= (provider.length >= 7 ? 2 : 1));
    return close.length === 1 ? close[0] : name;
  }

  function suggestEmail(value) {
    const parts = parseEmail(value);
    if (!parts) return null;
    const { local, domain } = parts;
    const [name, ...rest] = domain.toLowerCase().split(".");
    const provider = closestProvider(name);
    let ending = rest.join(".");
    if (provider === "gmail") ending = "com";
    else if (COM_TYPOS.has(ending)) ending = "com";
    const fixedLocal = ASCII_ONLY.has(provider)
      ? local.normalize("NFD").replace(/\p{M}/gu, "")
      : local;
    const suggestion = `${fixedLocal}@${provider}.${ending}`;
    return suggestion.toLowerCase() === `${local}@${domain}`.toLowerCase() || !isEmail(suggestion)
      ? null
      : suggestion;
  }

  /*
    TELÉFONO: números, espacios, +, guiones, puntos y paréntesis, con entre 8
    y 15 números (el máximo internacional). Admite números de otros países.
  */
  const PHONE_ALLOWED = /^[\d\s+\-().]*$/u;

  function checkPhone(value) {
    const phone = String(value || "").trim();
    if (!phone) return problem(MESSAGES.phoneShort, "el teléfono");
    if (!PHONE_ALLOWED.test(phone)) return problem(MESSAGES.phoneLetters, "un teléfono válido", true);
    const digits = (phone.match(/\d/g) || []).length;
    if (digits < 8) return problem(MESSAGES.phoneShort, "un teléfono de al menos 8 números", true);
    if (digits > 15) return problem(MESSAGES.phoneLong, "un teléfono válido", true);
    return null;
  }

  // Los avisos de los campos que tienen problema, por campo: fieldErrors({ name, email }) → { email: "…" }.
  const CHECKS = { name: checkName, email: checkEmail, phone: checkPhone };

  function fieldErrors(values) {
    return Object.fromEntries(Object.entries(values)
      .map(([key, value]) => [key, CHECKS[key](value)?.message])
      .filter(([, message]) => message));
  }

  // El servidor lo devuelve cuando lo que va después de la @ no existe (api/_lib/email-domain.js).
  const EMAIL_NO_DOMAIN = Object.freeze(problem(MESSAGES.emailNoDomain, "un correo válido", true));

  return {
    EMAIL_NO_DOMAIN,
    LIMITS,
    MESSAGES,
    checkEmail,
    checkName,
    checkPhone,
    fieldErrors,
    isEmail,
    parseEmail,
    suggestEmail
  };
});
