"use strict";

/*
  ¿Existe lo que va después de la @? Se le pregunta al DNS si ese dominio
  recibe correo: frena "asdf@asdf.asdf" o "nombre@gmail.con". No puede saber
  si la casilla existe ("noexiste123@gmail.com" pasa): para eso habría que
  mandarle un código a la persona.

  Si el DNS no contesta o tarda, el correo se acepta: un problema de internet
  no puede dejar a nadie sin agendar ni sin consultar.
*/

const dns = require("node:dns");
const { domainToASCII } = require("node:url");
const { EMAIL_NO_DOMAIN, parseEmail } = require("../../assets/fields.js");

const TIMEOUT_MS = 3000;
// Las pruebas reemplazan estas funciones para no salir a internet.
const resolver = new dns.promises.Resolver({ timeout: 1500, tries: 2 });

// ENOTFOUND: el dominio no existe. ENODATA: existe, pero no tiene ese tipo de registro.
async function lookup(query, domain) {
  try {
    return { records: await query(domain) };
  } catch (error) {
    if (error.code === "ENOTFOUND") return { missing: true, records: [] };
    if (error.code === "ENODATA") return { records: [] };
    return { failed: true, records: [] };
  }
}

/*
  true: recibe correo. false: seguro que no (el dominio no existe, no tiene
  dónde recibir correo o avisa que no lo recibe). null: no se pudo saber.
*/
async function domainReceivesMail(domain) {
  const ascii = domainToASCII(String(domain || "").trim());
  if (!ascii) return false;

  const mx = await lookup((name) => resolver.resolveMx(name), ascii);
  if (mx.failed) return null;
  if (mx.missing) return false;
  if (mx.records.length) {
    // "MX nulo" (RFC 7505): el dominio publica que no recibe correo.
    return mx.records.some((record) => record.exchange && record.exchange !== ".");
  }

  // Sin MX, el correo va a la dirección del dominio, si tiene.
  const addresses = await Promise.all([
    lookup((name) => resolver.resolve4(name), ascii),
    lookup((name) => resolver.resolve6(name), ascii)
  ]);
  if (addresses.some((result) => result.records.length)) return true;
  return addresses.some((result) => result.failed) ? null : false;
}

// true solo si se sabe que el dominio del correo no recibe correo.
async function emailDomainMissing(email, { timeoutMs = TIMEOUT_MS } = {}) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    return (await Promise.race([domainReceivesMail(parseEmail(email)?.domain), timeout])) === false;
  } finally {
    clearTimeout(timer);
  }
}

// Los avisos por campo para responder 400, como los de la validación, o null si el correo puede recibir.
async function emailDomainErrors(email) {
  return (await emailDomainMissing(email)) ? { email: EMAIL_NO_DOMAIN.message } : null;
}

module.exports = { domainReceivesMail, emailDomainErrors, emailDomainMissing, resolver };
