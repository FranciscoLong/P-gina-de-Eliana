"use strict";

/*
  Consultas por correo desde la página. La persona deja su nombre, su correo,
  el trámite (opcional) y su consulta, y marca el consentimiento (el mismo de
  la agenda); a Eliana le llega un correo con
  «Responder a» = el correo de la persona. El correo de Eliana no aparece en la
  página: la persona lo ve recién cuando Eliana le contesta.

  A la persona no se le manda copia: cualquiera podría poner el correo de otro
  y usar el formulario para mandarle correos.
*/

const { DEFAULT_SERVICE, SERVICES, cleanText } = require("./booking");
const { officeInbox } = require("./booking-emails");
// Nombre y correo se revisan con las mismas reglas que la agenda y la página.
const SiteFields = require("../../assets/fields.js");

const CONTACT_LIMITS = Object.freeze({ name: SiteFields.LIMITS.name, email: SiteFields.LIMITS.email, message: 2000 });

function validateContact(input) {
  const value = input && typeof input === "object" ? input : {};
  const errors = {};
  const service = cleanText(value.service, 120);
  const name = cleanText(value.name, CONTACT_LIMITS.name);
  const email = cleanText(value.email, CONTACT_LIMITS.email).toLowerCase();
  const message = cleanText(value.message, CONTACT_LIMITS.message + 1, { multiline: true });
  const idempotencyKey = cleanText(value.idempotencyKey, 128);

  // El trámite es opcional: vacío vale; si viene, tiene que ser uno de la lista.
  if (service && !SERVICES.includes(service)) errors.service = "Elegí un trámite de la lista.";
  const nameProblem = SiteFields.checkName(name);
  const emailProblem = SiteFields.checkEmail(email);
  if (nameProblem) errors.name = nameProblem.message;
  if (emailProblem) errors.email = emailProblem.message;
  if (!message) errors.message = "Escribí tu consulta.";
  else if (message.length > CONTACT_LIMITS.message) {
    errors.message = `La consulta no puede superar los ${CONTACT_LIMITS.message} caracteres.`;
  }
  if (value.consent !== true) errors.consent = "Necesitamos tu consentimiento para enviar la consulta.";
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)) {
    errors.idempotencyKey = "No se pudo enviar la consulta. Volvé a intentar.";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    value: { service: service || DEFAULT_SERVICE, name, email, message, idempotencyKey }
  };
}

// El correo que le llega a Eliana. Texto plano, como los de la agenda.
function officeContactMessage(contact, env = process.env) {
  return {
    to: officeInbox(env),
    replyTo: contact.email,
    subject: `Consulta desde la página: ${contact.service} · ${contact.name}`,
    text: [
      "Llegó una consulta desde la página.",
      "",
      `Trámite: ${contact.service}`,
      `Nombre: ${contact.name}`,
      `Correo: ${contact.email}`,
      "",
      "Consulta:",
      contact.message,
      "",
      "Respondiendo este correo le escribís directamente a quien hizo la consulta."
    ].join("\n")
  };
}

module.exports = { CONTACT_LIMITS, officeContactMessage, validateContact };
