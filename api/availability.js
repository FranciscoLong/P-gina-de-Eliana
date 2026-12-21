"use strict";

/*
  Horas que se pueden elegir en los próximos 45 días. Cada día trae solo las
  horas libres ("09:00", "09:05"…); un día sin ninguna viene con la lista
  vacía y la página lo muestra tachado. Nunca se devuelve qué evento ocupa
  un horario.

  La respuesta correcta se guarda 10 segundos en la CDN de Vercel: así una
  ráfaga de visitas no agota la cuota de Google, y un día que Eliana bloquea
  se ve enseguida. Que un horario figure libre unos segundos de más no
  confirma nada, porque /api/bookings vuelve a consultar Google antes de
  crear el turno.
*/

const { TIME_ZONE, UTC_OFFSET, addDays, bookableDays, gapMinutesFor, isFree, readRules } = require("./_lib/booking");
const { createCalendarClient } = require("./_lib/google-calendar");
const { blockedIntervals } = require("./_lib/reservations");
const { UNAVAILABLE_MESSAGE, bookingEnabled, calendarIds, originAllowed, send } = require("./_security");

const calendar = createCalendarClient();
const SHARED_CACHE = "public, max-age=0, s-maxage=10";

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return send(res, 405, { error: "Método no permitido." });
  }
  if (!bookingEnabled()) {
    return send(res, 503, { error: UNAVAILABLE_MESSAGE });
  }
  if (!originAllowed(req)) {
    return send(res, 403, { error: "Origen no autorizado." });
  }

  try {
    const rules = readRules();
    const days = bookableDays(new Date(), rules);
    if (!days.length) {
      return send(res, 200, { timeZone: TIME_ZONE, utcOffset: UTC_OFFSET, days: [] }, SHARED_CACHE);
    }

    // Días enteros: el margen de la primera y la última hora del rango cae adentro.
    const busy = await blockedIntervals(
      calendar,
      calendarIds(),
      `${days[0].date}T00:00:00${UTC_OFFSET}`,
      `${addDays(days.at(-1).date, 1)}T00:00:00${UTC_OFFSET}`
    );

    return send(res, 200, {
      timeZone: TIME_ZONE,
      utcOffset: UTC_OFFSET,
      days: days.map((day) => {
        const gapMinutes = gapMinutesFor(day.date, rules);
        // Solo lo de ese día: el margen nunca cruza la medianoche y así no se compara todo contra todo.
        const dayStart = Date.parse(`${day.date}T00:00:00${UTC_OFFSET}`);
        const dayEnd = dayStart + 24 * 3600000;
        const dayBusy = busy.filter((interval) => Date.parse(interval.start) < dayEnd && Date.parse(interval.end) > dayStart);
        return {
          date: day.date,
          times: day.slots
            .filter((slot) => isFree(slot, dayBusy, gapMinutes))
            .map((slot) => slot.start.slice(11, 16))
        };
      })
    }, SHARED_CACHE);
  } catch (error) {
    console.error("booking availability failed", {
      code: error.code,
      status: error.status,
      reason: error.reason,
      detail: error.detail
    });
    return send(res, 503, { error: UNAVAILABLE_MESSAGE });
  }
};
