"use strict";
// node --test

const test = require("node:test");
const assert = require("node:assert/strict");
const Perm = require("./book.js");

// Made by `perm export line` of a server.
const FROM_SERVER = "perm1:H4sIAAAAAAAC_61RMY7CMBD8ymnLU4RIcRyX6u4NVyKKBW-IRRJH6w0IIUp-RQn_Ym0ZYXpceWZXM6PZIzD2Ww_VEdB0tg-fHjuCKuECxEob8F_A1gujOP64nm8XHa5d61iHTEbRnuymEajm0wIaawypnvBIBVAvbCn6ME4-H7Rv3DCpmVS_xtbTqYABWZd1cwE7O8BSKUM1jq1k2R7MM12WJQuS5Yj6eZAXr2AT7J4WAb1RXuHoiWMD37OvWVn-zKfplb9eCLtobtfbFODfdbRy5gAv7cXGUn-qma63SNdSn9MdcNYhRdMBAAA";
const plain = (book) => JSON.parse(JSON.stringify(book));

test("a line of the server comes back the same", async () => {
  const book = await Perm.fromText(FROM_SERVER);
  assert.deepEqual(Object.keys(book.ranks).sort(), ["admin", "default", "vip"]);
  assert.equal(book.ranks.admin.title, "Administrator ąż");
  assert.equal(book.ranks.admin.weight, 80);
  assert.deepEqual(plain(book.ranks.admin.entries), { "ra.*": true, "shop.free": false });
  assert.deepEqual(plain(await Perm.fromText(await Perm.toLine(book))), plain(book));
});

test("the line is found in what was copied around it", async () => {
  const book = plain(await Perm.fromText(FROM_SERVER));
  const broken = FROM_SERVER.replace(/(.{70})/g, "$1\n      ");
  for (const text of [
    `All ranks and players.\n    ${FROM_SERVER}\nIt is too long`,
    `perm import ${FROM_SERVER} confirm`,
    `All ranks\n${broken}\nIt is too long`,
  ]) {
    assert.deepEqual(plain(await Perm.fromText(text)), book);
  }
});

test("a wrong line is refused", async () => {
  await assert.rejects(Perm.fromText("hello"), /no line/);
  await assert.rejects(Perm.fromText(FROM_SERVER.slice(0, -4)), /not complete/);
  await assert.rejects(Perm.fromText(FROM_SERVER.replace("perm1", "perm2")), /another version/);
  const refused = async (make) => {
    const book = Perm.copy(await Perm.fromText(FROM_SERVER));
    make(book);
    await assert.rejects(Perm.fromText(await Perm.toLine(book)));
  };
  await refused((book) => { delete book.ranks.default; });
  await refused((book) => { book.ranks.admin.parents = ["none"]; });
  await refused((book) => { book.ranks.admin.weight = 256; });
  await refused((book) => { book.ranks.admin.title = "<b>"; });
  await refused((book) => { book.ranks.admin.entries["RA.*"] = true; });
  await refused((book) => { book.ranks.admin.more = 1; });
  await refused((book) => { book.users.nickname = { ...Perm.newUser(), ranks: ["vip"] }; });
});

test("permissions are written as the server writes them", () => {
  for (const [text, name] of [
    [" RA.Noclip ", "ra.noclip"], ["*", ".*"], [".^*", ".*"], ["ra.*.*", "ra.*"],
    ["ra.map-editor", "ra.map-editor.*"], ["Shop.Buy", "shop.buy"], ["a.*.*", "a.*.*"],
  ]) {
    assert.equal(Perm.newPermission(text), name);
  }
  for (const text of ["", "a b", "a..b", "-a", "a*", "<a>", "ra.nothing", "a".repeat(129)]) {
    assert.throws(() => Perm.newPermission(text), undefined, text);
  }
  assert.equal(Perm.show("ra.afkimmunity"), "ra.AFKImmunity");
});

test("a rank is renamed and deleted everywhere", async () => {
  const before = await Perm.fromText(FROM_SERVER);
  const book = Perm.copy(before);
  Perm.renameRank(book, "vip", "gold");
  assert.deepEqual(book.ranks.admin.parents, ["gold"]);
  assert.throws(() => Perm.renameRank(book, "gold", "admin"));
  Perm.deleteRank(book, "admin");
  assert.ok(Object.values(book.users).every((user) => !user.ranks.includes("admin")));
  assert.deepEqual(Object.keys(before.ranks).sort(), ["admin", "default", "vip"]);
});

test("the changes are told, and a player with nothing is not kept", async () => {
  const before = await Perm.fromText(FROM_SERVER);
  const book = Perm.copy(before);
  assert.deepEqual(Perm.changes(before, book), []);
  book.ranks.vip.entries["ra.noclip"] = false;
  book.users["76561198000000009@steam"] = Perm.newUser();
  assert.deepEqual(Perm.changes(before, Perm.withoutNothing(book)), ["Rank vip: ra.Noclip denied"]);
  const back = await Perm.fromText(await Perm.toLine(book));
  assert.equal(back.users["76561198000000009@steam"], undefined);
});

test("names that JavaScript knows are only names", async () => {
  const book = Perm.emptyBook();
  for (const name of ["constructor", "tostring"]) {
    assert.equal(book.ranks[name], undefined);
    book.ranks[name] = Perm.newRank(name);
    book.ranks[name].entries["constructor"] = true;
  }
  assert.deepEqual(plain(await Perm.fromText(await Perm.toLine(book))), plain(book));
});
