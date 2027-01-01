// The ranks and players of `perm export line`, with the rules of SLRusted (crates/sl-admin/src/perm).
"use strict";

const Perm = (() => {
  const START = "perm1:";
  const DEFAULT_RANK = "default";
  const MAX_UNPACKED = 16 * 1024 * 1024;
  const MAX_TITLE = 64;
  /** Longer lines do not fit into what a Linux terminal takes at once. */
  const LINE_FOR_TERMINAL = 4000;

  // `PERMISSION_NAMES` in SLRusted's crates/sl-admin/src/permissions.rs.
  const RA = [
    "KickingAndShortTermBanning", "BanningUpToDay", "LongTermBanning", "ForceclassSelf",
    "ForceclassToSpectator", "ForceclassWithoutRestrictions", "GivingItems", "WarheadEvents",
    "RespawnEvents", "RoundEvents", "SetGroup", "GameplayData", "Overwatch", "FacilityManagement",
    "PlayersManagement", "PermissionsManagement", "ServerConsoleCommands", "ViewHiddenBadges",
    "ServerConfigs", "Broadcasting", "PlayerSensitiveDataAccess", "Noclip", "AFKImmunity",
    "AdminChat", "ViewHiddenGlobalBadges", "Announcer", "Effects", "FriendlyFireDetectorImmunity",
    "FriendlyFireDetectorTempDisable", "ServerLogLiveFeed", "ExecuteAs", "Vanish",
  ];
  // `MAP_EDITOR_COMMANDS` in SLRusted's crates/sl-admin/src/perm/mod.rs.
  const MAP_EDITOR = [
    "list", "load", "unload", "create", "delete", "save", "merge", "objimport", "diff", "toolgun",
    "select", "position", "rotation", "scale", "modify", "undo", "redo", "copy", "paste", "snap",
    "align", "indicators",
  ];
  const KNOWN = [
    "ra.*", ".*", ...RA.map((name) => `ra.${name}`), "ra.rspark", "ra.map-editor.*",
    ...MAP_EDITOR.map((command) => `ra.map-editor.${command}`),
  ];
  const SHOWN = new Map(KNOWN.map((name) => [name.toLowerCase(), name]));

  // Badge colors players can have, as the `colors` command lists them.
  const COLORS = {
    pink: "#FF96DE", red: "#C50000", brown: "#944710", silver: "#A0A0A0", light_green: "#32CD32",
    crimson: "#DC143C", cyan: "#00B7EB", aqua: "#00FFFF", deep_pink: "#FF1493", tomato: "#FF6448",
    yellow: "#FAFF86", magenta: "#FF0090", blue_green: "#4DFFB8", orange: "#FF9966",
    lime: "#BFFF00", green: "#228B22", emerald: "#50C878", carmine: "#960018", nickel: "#727472",
    mint: "#98FB98", army_green: "#4B5320", pumpkin: "#EE7600",
  };

  const isObject = (value) =>
    typeof value === "object" && value !== null && !Array.isArray(value);
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

  // ---- names ----

  function splitStars(entry) {
    if (entry.endsWith(".^*")) return [entry.slice(0, -3), Infinity];
    let levels = 0;
    while (entry.endsWith(".*")) {
      entry = entry.slice(0, -2);
      levels += 1;
    }
    return [entry, levels];
  }

  /** A permission as it is kept: in small letters, with one spelling for "all". */
  function permissionName(text) {
    const name = text.trim().toLowerCase();
    const [named, levels] = splitStars(name);
    if (name === "*" || (named === "" && levels > 0)) return ".*";
    if (named === "ra" && levels > 0) return "ra.*";
    if (named === "ra.map-editor") return "ra.map-editor.*";
    const wrong =
      named === "" ||
      new TextEncoder().encode(name).length > 128 ||
      named.startsWith("-") ||
      named.split(".").includes("") ||
      /[\s\p{Cc}*^<>"']/u.test(named);
    if (wrong) {
      throw new Error(`"${text.trim()}" is not a permission. Examples: myplugin.heal, myplugin.*, ra.*`);
    }
    return name;
  }

  /** The same, and one of the Remote Admin has to exist. */
  function newPermission(text) {
    const name = permissionName(text);
    if (name.startsWith("ra.") && !SHOWN.has(name)) {
      throw new Error(`The Remote Admin has no permission "${name}". Pick one from the list.`);
    }
    return name;
  }

  function rankName(text) {
    const name = text.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(name)) {
      throw new Error("The name of a rank has up to 32 letters, digits, _ and -.");
    }
    return name;
  }

  function userId(text) {
    const id = text.trim().toLowerCase();
    if (!/^([0-9]{17}@steam|[0-9]{17,20}@discord)$/.test(id)) {
      throw new Error("Write the ID with its ending, such as 76561198000000000@steam or 123456789012345678@discord.");
    }
    return id;
  }

  function badgeTitle(text) {
    const title = text.trim();
    if ([...title].length > MAX_TITLE || /[\p{Cc}<>]/u.test(title)) {
      throw new Error(`A badge has up to ${MAX_TITLE} characters, without < and >.`);
    }
    return title;
  }

  // ---- the book ----

  // Without a prototype, so that no name means something else to JavaScript.
  const dict = (entries = []) => {
    const out = Object.create(null);
    for (const [key, value] of entries) out[key] = value;
    return out;
  };
  const newRank = (name) => ({
    name, title: "", color: "", weight: 0, hidden: false, entries: dict(), parents: [],
  });
  const newUser = () => ({ nickname: "", entries: dict(), ranks: [] });
  const emptyBook = () => ({
    ranks: dict([[DEFAULT_RANK, newRank(DEFAULT_RANK)]]),
    users: dict(),
  });

  function fields(value, wanted, what) {
    const right =
      isObject(value) &&
      Object.keys(value).length === Object.keys(wanted).length &&
      Object.entries(wanted).every(([key, fits]) => has(value, key) && fits(value[key]));
    if (!right) throw new Error(`${what} is not as this page knows it.`);
  }
  const isText = (value) => typeof value === "string";
  const isTextList = (value) => Array.isArray(value) && value.every(isText);
  const isEntries = (value) =>
    isObject(value) && Object.values(value).every((given) => typeof given === "boolean");

  /** Checks what was read, and copies only what it knows. */
  function checkedBook(raw) {
    fields(raw, { ranks: isObject, users: isObject }, "The line");
    const same = (made, name) => {
      if (made !== name) throw new Error(`"${name}" is not written as the server writes it.`);
    };
    const entries = (list) => {
      for (const name of Object.keys(list)) same(permissionName(name), name);
      return dict(Object.entries(list));
    };
    const book = { ranks: dict(), users: dict() };
    for (const [name, rank] of Object.entries(raw.ranks)) {
      fields(rank, {
        name: isText, title: isText, color: isText, entries: isEntries, parents: isTextList,
        weight: (value) => Number.isInteger(value) && value >= 0 && value <= 255,
        hidden: (value) => typeof value === "boolean",
      }, `Rank ${name}`);
      same(rankName(name), name);
      same(rank.name, name);
      if (/[\p{Cc}<>]/u.test(rank.title + rank.color)) {
        throw new Error(`The badge of rank ${name} is wrong.`);
      }
      book.ranks[name] = { ...rank, entries: entries(rank.entries), parents: [...rank.parents] };
    }
    for (const [id, user] of Object.entries(raw.users)) {
      fields(user, { nickname: isText, entries: isEntries, ranks: isTextList }, `Player ${id}`);
      same(userId(id), id);
      book.users[id] = { ...user, entries: entries(user.entries), ranks: [...user.ranks] };
    }
    const first = book.ranks[DEFAULT_RANK];
    if (!first || first.weight !== 0 || first.title !== "") {
      throw new Error(`Rank ${DEFAULT_RANK} is missing or changed.`);
    }
    const parents = [
      ...Object.values(book.ranks).map((rank) => rank.parents),
      ...Object.values(book.users).map((user) => user.ranks),
    ];
    for (const name of parents.flat()) {
      if (!book.ranks[name]) throw new Error(`There is no rank ${name} in the line.`);
    }
    return book;
  }

  const copy = (book) => ({
    ranks: dict(Object.entries(book.ranks).map(([name, rank]) =>
      [name, { ...rank, entries: dict(Object.entries(rank.entries)), parents: [...rank.parents] }])),
    users: dict(Object.entries(book.users).map(([id, user]) =>
      [id, { ...user, entries: dict(Object.entries(user.entries)), ranks: [...user.ranks] }])),
  });

  const isNothing = (user) => user.ranks.length === 0 && Object.keys(user.entries).length === 0;

  /** The server keeps no player who has nothing. */
  const withoutNothing = (book) => ({
    ranks: book.ranks,
    users: dict(Object.entries(book.users).filter(([, user]) => !isNothing(user))),
  });

  function deleteRank(book, name) {
    delete book.ranks[name];
    for (const rank of Object.values(book.ranks)) {
      rank.parents = rank.parents.filter((parent) => parent !== name);
    }
    for (const user of Object.values(book.users)) {
      user.ranks = user.ranks.filter((rank) => rank !== name);
    }
  }

  function renameRank(book, from, to) {
    if (book.ranks[to]) throw new Error(`Rank ${to} exists already.`);
    const swap = (names) => names.map((name) => (name === from ? to : name));
    book.ranks[to] = { ...book.ranks[from], name: to };
    delete book.ranks[from];
    for (const rank of Object.values(book.ranks)) rank.parents = swap(rank.parents);
    for (const user of Object.values(book.users)) user.ranks = swap(user.ranks);
  }

  /** What differs between two books, one sentence each. */
  function changes(before, after) {
    const out = [];
    const list = (who, was, is) => {
      for (const name of new Set([...Object.keys(was), ...Object.keys(is)])) {
        if (was[name] === is[name]) continue;
        const now = is[name] === undefined ? "removed" : is[name] ? "allowed" : "denied";
        out.push(`${who}: ${show(name)} ${now}`);
      }
    };
    const names = (who, was, is, given, taken) => {
      for (const name of is) if (!was.includes(name)) out.push(`${who}: ${given} ${name}`);
      for (const name of was) if (!is.includes(name)) out.push(`${who}: ${taken} ${name}`);
    };
    for (const name of Object.keys(before.ranks)) {
      if (!after.ranks[name]) out.push(`Rank ${name}: deleted`);
    }
    for (const [name, rank] of Object.entries(after.ranks)) {
      const who = `Rank ${name}`;
      const was = before.ranks[name] ?? newRank(name);
      if (!before.ranks[name]) out.push(`${who}: new`);
      if (was.title !== rank.title) out.push(`${who}: badge "${rank.title}"`);
      if (was.color !== rank.color) out.push(`${who}: color ${rank.color || "none"}`);
      if (was.weight !== rank.weight) out.push(`${who}: weight ${rank.weight}`);
      if (was.hidden !== rank.hidden) out.push(`${who}: badge ${rank.hidden ? "hidden" : "shown"} at first`);
      list(who, was.entries, rank.entries);
      names(who, was.parents, rank.parents, "inherits from", "no longer inherits from");
    }
    for (const [id, user] of Object.entries(before.users)) {
      if (!after.users[id]) out.push(`Player ${user.nickname || id}: removed`);
    }
    for (const [id, user] of Object.entries(after.users)) {
      const who = `Player ${user.nickname || id}`;
      const was = before.users[id] ?? newUser();
      list(who, was.entries, user.entries);
      names(who, was.ranks, user.ranks, "got rank", "lost rank");
    }
    return out;
  }

  /** A permission as the documentation writes it, `ra.Noclip`. */
  const show = (name) => SHOWN.get(name) ?? name;

  // ---- the line ----

  async function pass(bytes, through, limit = Infinity) {
    const reader = new Blob([bytes]).stream().pipeThrough(through).getReader();
    const parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new RangeError("too big");
      }
      parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }

  async function toLine(book) {
    // A dict has no toJSON to be mistaken for, so this is the book and nothing else.
    const json = new TextEncoder().encode(JSON.stringify(withoutNothing(book)));
    const packed = await pass(json, new CompressionStream("gzip"));
    let text = "";
    for (const byte of packed) text += String.fromCharCode(byte);
    return START + btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  }

  async function unpack(code) {
    const text = atob(code.replaceAll("-", "+").replaceAll("_", "/"));
    const packed = Uint8Array.from(text, (letter) => letter.charCodeAt(0));
    const json = await pass(packed, new DecompressionStream("gzip"), MAX_UNPACKED);
    return new TextDecoder("utf-8", { fatal: true }).decode(json);
  }

  /** Finds the line in whatever was pasted, also when the console broke it into several. */
  async function fromText(text) {
    const at = text.search(/perm\d+:/);
    if (at < 0) throw new Error(`There is no line in it. It starts with ${START}`);
    if (!text.startsWith(START, at)) {
      throw new Error("The line is from a server of another version than this page.");
    }
    const pieces = text.slice(at + START.length).split(/\s+/);
    let code = "";
    let json = null;
    for (const piece of pieces) {
      if (!/^[A-Za-z0-9_-]+$/.test(piece)) break;
      code += piece;
      try {
        json = await unpack(code);
        break;
      } catch (error) {
        if (error instanceof RangeError) throw new Error("The line is too big.");
      }
    }
    if (json === null) throw new Error("The line is not complete. Copy the whole line again.");
    return checkedBook(JSON.parse(json));
  }

  return {
    COLORS, DEFAULT_RANK, KNOWN, LINE_FOR_TERMINAL, MAX_TITLE, badgeTitle, changes, copy, deleteRank,
    emptyBook, fromText, isNothing, newPermission, newRank, newUser, rankName, renameRank, show,
    toLine, userId, withoutNothing,
  };
})();

if (typeof module !== "undefined") module.exports = Perm;
