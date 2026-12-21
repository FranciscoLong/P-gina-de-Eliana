const test = require("node:test");
const assert = require("node:assert/strict");

const { domainReceivesMail, emailDomainMissing, resolver } = require("../api/_lib/email-domain");

const fail = (code) => async () => {
  throw Object.assign(new Error(code), { code });
};

function fakeDns(t, { mx, a = fail("ENODATA"), aaaa = fail("ENODATA") }) {
  t.mock.method(resolver, "resolveMx", mx);
  t.mock.method(resolver, "resolve4", a);
  t.mock.method(resolver, "resolve6", aaaa);
}

test("un dominio con MX recibe correo", async (t) => {
  fakeDns(t, { mx: async () => [{ exchange: "mx.gmail.com", priority: 5 }] });
  assert.equal(await domainReceivesMail("gmail.com"), true);
  assert.equal(await emailDomainMissing("nombre@gmail.com"), false);
});

test("un dominio que no existe no recibe correo", async (t) => {
  fakeDns(t, { mx: fail("ENOTFOUND") });
  assert.equal(await domainReceivesMail("asdf.asdf"), false);
  assert.equal(await emailDomainMissing("nombre@asdf.asdf"), true);
});

test("un dominio con MX nulo avisa que no recibe correo", async (t) => {
  fakeDns(t, { mx: async () => [{ exchange: "", priority: 0 }] });
  assert.equal(await emailDomainMissing("nombre@example.com"), true);
});

test("sin MX, recibe correo si el dominio tiene dirección", async (t) => {
  fakeDns(t, { mx: fail("ENODATA"), a: async () => ["192.0.2.1"] });
  assert.equal(await emailDomainMissing("nombre@empresa.uy"), false);
});

test("sin MX ni dirección, no recibe correo", async (t) => {
  fakeDns(t, { mx: fail("ENODATA") });
  assert.equal(await emailDomainMissing("nombre@empresa.uy"), true);
});

test("si el DNS falla o tarda, el correo se acepta", async (t) => {
  fakeDns(t, { mx: fail("ETIMEOUT") });
  assert.equal(await domainReceivesMail("gmail.com"), null);
  assert.equal(await emailDomainMissing("nombre@gmail.com"), false);

  fakeDns(t, { mx: fail("ENODATA"), a: fail("ESERVFAIL") });
  assert.equal(await emailDomainMissing("nombre@empresa.uy"), false);

  fakeDns(t, { mx: () => new Promise(() => {}) });
  assert.equal(await emailDomainMissing("nombre@lento.uy", { timeoutMs: 20 }), false);
});

test("los dominios con tilde se consultan en el formato del DNS", async (t) => {
  const asked = [];
  fakeDns(t, { mx: async (domain) => { asked.push(domain); return [{ exchange: "mx.x", priority: 1 }]; } });
  assert.equal(await emailDomainMissing("nombre@ñandú.uy"), false);
  assert.deepEqual(asked, ["xn--and-6ma2c.uy"]);
});
