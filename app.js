"use strict";

const app = document.getElementById("app");
const dialog = document.getElementById("dialog");

/** Everything the page shows. `kind` and `name` are the row that is open, `name` is null when none is. */
const state = { book: null, opened: null, past: [], kind: "rank", name: null, search: "" };

// ---- small helpers ----

/** Text always goes in as text, never as HTML. */
function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) element.addEventListener(key.slice(2), value);
    else if (key in element && key !== "list") element[key] = value;
    else element.setAttribute(key, value);
  }
  element.append(...children.flat().filter((child) => child !== null && child !== undefined));
  return element;
}

const byName = (a, b) => a.localeCompare(b, "en", { numeric: true });
const ranksInOrder = () =>
  Object.values(state.book.ranks).sort((a, b) => b.weight - a.weight || byName(a.name, b.name));
const membersOf = (rank) =>
  Object.entries(state.book.users).filter(([, user]) => user.ranks.includes(rank));
const opened = () =>
  state.kind === "rank" ? state.book.ranks[state.name] : state.book.users[state.name];
const count = (number, one) => `${number} ${one}${number === 1 ? "" : "s"}`;
const isChanged = () =>
  Perm.changes(state.opened, Perm.withoutNothing(state.book)).length > 0;

/** Gives the element the color of a rank. */
function colored(color, element) {
  if (Perm.COLORS[color]) element.style.setProperty("--color", Perm.COLORS[color]);
  return element;
}

/** Makes a change that can be undone. An error in it changes nothing and is shown by the field. */
function change(make, field) {
  const before = { book: Perm.copy(state.book), kind: state.kind, name: state.name };
  try {
    make(state.book);
  } catch (error) {
    state.book = before.book;
    if (field) complain(field, error.message);
    return false;
  }
  if (JSON.stringify(before.book) !== JSON.stringify(state.book)) {
    state.past.push(before);
    if (state.past.length > 200) state.past.shift();
  }
  renderSoon();
  return true;
}

// Leaving a field changes the book in the middle of a click or of the Tab key. What was clicked has
// to stay there until that is over.
let pointerDown = false;
let waiting = false;
function renderSoon() {
  waiting = true;
  setTimeout(() => {
    if (!waiting || pointerDown || !state.book) return;
    render();
  });
}
window.addEventListener("pointerdown", () => {
  pointerDown = true;
}, true);
for (const over of ["pointerup", "pointercancel"]) {
  window.addEventListener(over, () => {
    pointerDown = false;
    if (waiting) renderSoon();
  }, true);
}

function undo() {
  const before = state.past.pop();
  if (before) Object.assign(state, before);
  render();
}

function complain(field, text) {
  const note = field.closest(".field, form")?.querySelector(".error");
  if (note) note.textContent = text;
  field.setAttribute("aria-invalid", "true");
  field.addEventListener("input", () => {
    if (note) note.textContent = "";
    field.removeAttribute("aria-invalid");
  }, { once: true });
  field.focus();
}

function open(kind, name) {
  Object.assign(state, { kind, name, search: "" });
  render();
  const row = document.querySelector("details[open]");
  row?.querySelector("summary").focus({ preventScroll: true });
  row?.scrollIntoView({ block: "center" });
}

/** A word with a description. */
function help(word, text, side = "") {
  return h("span", { className: `help ${side}`, tabIndex: 0 }, word, h("span", { className: "info" }, text));
}

const error = () => h("p", { className: "error", role: "alert" });

// ---- the first screen ----

function start(message = "") {
  const text = h("textarea", {
    id: "line", rows: 6, spellcheck: false, placeholder: "perm1:…", autocomplete: "off",
  });
  const note = h("p", { className: "error", role: "alert" }, message);
  const load = async () => {
    note.textContent = "";
    try {
      begin(await Perm.fromText(text.value));
    } catch (problem) {
      note.textContent = problem.message;
    }
  };
  // Pasting is enough when the line is a good one.
  text.addEventListener("paste", () => setTimeout(load));
  const step = (color, where, what) => h("div", { className: color }, h("small", {}, where), h("strong", {}, what));
  app.replaceChildren(
    h("h1", {}, "Server permissions"),
    h("p", { className: "quiet" }, "Change the ranks and players of a SLRusted server"),
    h("div", { className: "tiles" },
      step("game", "1. In the server console", "perm export line"),
      step("plugins", "2. Here", "Paste the line"),
      step("network", "3. Back in the console", "Type the command")),
    h("h2", {}, h("label", { htmlFor: "line" }, "Line from the server")),
    text, note,
    h("div", { className: "buttons" },
      h("button", { className: "main", onclick: load }, "Open"),
      h("button", { onclick: () => begin(Perm.emptyBook()) }, "Start with no ranks")),
    h("footer", { className: "quiet" },
      h("p", {}, "Everything stays in this browser tab. The page sends and saves nothing.")));
  text.focus();
}

function begin(book) {
  Object.assign(state, { book, opened: Perm.copy(book), past: [], search: "", kind: "rank", name: null });
  app.classList.add("drawn");
  render();
  // Only the first time, not after every change.
  setTimeout(() => app.classList.remove("drawn"), 1000);
}

// ---- the editor ----

function render() {
  if (!opened()) state.name = null;
  waiting = false;
  const scrolled = scrollY;
  // A row that was closed keeps its fields until now.
  const controls = () => [...app.querySelectorAll("button, input, select, summary")]
    .filter((control) => !control.closest("details:not([open]) > .in"));
  const focused = { id: document.activeElement?.id, at: controls().indexOf(document.activeElement) };
  const permissions = new Set(Perm.KNOWN);
  for (const holder of [...Object.values(state.book.ranks), ...Object.values(state.book.users)]) {
    for (const name of Object.keys(holder.entries)) permissions.add(Perm.show(name));
  }
  document.getElementById("known").replaceChildren(
    ...[...permissions].map((value) => h("option", { value })));
  const ranks = ranksInOrder();
  const users = Object.values(state.book.users);
  const given = [...ranks, ...users].reduce((sum, holder) => sum + Object.keys(holder.entries).length, 0);
  const changed = Perm.changes(state.opened, Perm.withoutNothing(state.book)).length;
  const tile = (color, word, text, value, side) => h("div", { className: color },
    h("small", {}, help(word, text, side)), h("strong", {}, String(value)));
  app.replaceChildren(
    h("header", {},
      h("div", {},
        h("h1", {}, "Server permissions"),
        h("p", { className: "quiet" }, changed ? "Changed here, not on the server yet" : "As on the server")),
      h("button", { onclick: undo, disabled: state.past.length === 0 }, "Undo"),
      h("button", { onclick: leave }, "Open another"),
      h("button", { className: "main", onclick: finish }, "Get the command")),
    h("div", { className: "tiles" },
      tile("game", "Ranks", "With default, which everybody without a rank has.", ranks.length),
      tile("plugins", "Players", "Those with a rank or a permission of their own.", users.length),
      tile("other", "Permissions", "Allowed and denied, of all ranks and players.", given, "right"),
      tile("network", "Changes", "What is different from the line you opened.", changed, "right")),
    ...rankTable(ranks, users), ...playerTable(),
    h("footer", { className: "quiet" },
      h("p", {}, "Everything stays in this browser tab. The page sends and saves nothing.")));
  scrollTo(0, scrolled);
  const again = (focused.id && document.getElementById(focused.id)) || controls()[focused.at];
  again?.focus({ preventScroll: true });
}

/** A row that opens. What is in it is only made then. */
function row(kind, name, color, look, cells, fill) {
  const inside = h("div", { className: "in" });
  const show = () => inside.replaceChildren(h("div", { className: "inside" }, fill()));
  const details = colored(color, h("details", { className: look },
    h("summary", {
      className: kind === "rank" ? "row" : "moment",
      onclick: () => {
        // The click opens or closes it after this.
        Object.assign(state, { kind, name: details.open ? null : name });
        if (details.open) return;
        for (const other of app.querySelectorAll("details[open]")) {
          other.open = false;
          // It is still seen while it closes. An id must not be there twice.
          for (const field of other.querySelectorAll(".in [id]")) field.removeAttribute("id");
        }
        show();
      },
    }, cells), inside));
  if (state.kind === kind && state.name === name) {
    details.open = true;
    show();
  }
  return details;
}

// A player looks like their highest rank.
const highest = (user) => ranksInOrder().find((rank) => user.ranks.includes(rank.name));

function rankTable(ranks, users) {
  const parts = ranks
    .map((rank) => [rank, users.filter((user) => (highest(user)?.name ?? Perm.DEFAULT_RANK) === rank.name).length])
    .filter(([, players]) => players > 0);
  const bar = (share) => {
    const inner = h("span");
    inner.style.width = `${share * 100}%`;
    return h("span", { className: "bar" }, inner);
  };
  return [
    h("h2", {}, "Ranks"),
    ...(parts.length ? [
      h("div", { className: "tick" }, parts.map(([rank, players]) => {
        const part = colored(rank.color, h("span", { title: `${rank.name}: ${count(players, "player")}` },
          players / users.length > .12 ? rank.name : ""));
        part.style.width = `${players / users.length * 100}%`;
        return part;
      })),
      h("div", { className: "ends" },
        help(count(users.length, "player"), "Every player counts for their highest rank."),
        h("span", {}, count(ranks.length, "rank"))),
    ] : []),
    h("div", { className: "row head" },
      h("b", {}, "Rank"),
      h("i", {}, help("Weight", "The higher one wins, and cannot be kicked by a lower one.", "right")),
      h("i", {}, help("Players", "How many have this rank.", "right")),
      h("i", {}, help("Permissions", "Its own, without those of the ranks it inherits from.", "right")),
      h("i", {}, help("Badge", "What others see next to the name in the game.", "right"))),
    ...ranks.map((it) => row("rank", it.name, it.color, "part", [
      h("b", {}, it.name),
      h("i", {}, String(it.weight)),
      h("i", {}, it.name === Perm.DEFAULT_RANK ? "others" : String(membersOf(it.name).length)),
      h("i", {}, String(Object.keys(it.entries).length)),
      h("i", { className: it.title ? "" : "none" }, it.title || "none"),
      bar(it.weight / 255),
    ], rank)),
    adder("New rank", "name", (book, text) => {
      const name = Perm.rankName(text);
      if (book.ranks[name]) throw new Error(`Rank ${name} exists already.`);
      book.ranks[name] = Perm.newRank(name);
      Object.assign(state, { kind: "rank", name });
    }),
    h("p", { className: "key quiet" }, "Click a row to open it. A bar is the weight, up to 255."),
  ];
}

function playerTable() {
  const search = h("input", {
    type: "search", id: "search", placeholder: "Search", value: state.search, ariaLabel: "Search players",
    oninput: () => {
      state.search = search.value;
      fill();
    },
  });
  const list = h("div");
  const fill = () => {
    const wanted = state.search.trim().toLowerCase();
    const found = Object.entries(state.book.users)
      .filter(([id, user]) => [id, user.nickname, ...user.ranks].some((text) => text.toLowerCase().includes(wanted)))
      .sort(([a, x], [b, y]) => byName(x.nickname || a, y.nickname || b));
    list.replaceChildren(...found.map(([id, user]) => row("user", id, highest(user)?.color, "slow", [
      h("b", {}, user.nickname || id),
      h("i", {}, String(Object.keys(user.entries).length)),
      h("b", { className: "because" }, user.ranks.join(", ") || "no rank"),
    ], player)));
    if (!found.length) list.append(h("p", { className: "key quiet" }, wanted ? "Nobody found." : "Nobody yet."));
  };
  fill();
  return [
    h("div", { className: "above" }, h("h2", {}, "Players"), search),
    h("div", { className: "moment head" },
      h("b", {}, "Player"),
      h("i", {}, help("Permissions", "Their own, without those of the ranks.", "right")),
      h("b", {}, "Ranks")),
    list,
    adder("New player", "7656…@steam", (book, text) => {
      const id = Perm.userId(text);
      book.users[id] ??= Perm.newUser();
      Object.assign(state, { kind: "user", name: id, search: "" });
    }),
  ];
}

/** A field with a button that adds what is in it. */
function adder(label, placeholder, make, props = {}) {
  const field = h("input", {
    placeholder, ariaLabel: label, autocomplete: "off", spellcheck: false, required: true, ...props,
  });
  return h("form", {
    className: "adder", noValidate: true,
    onsubmit: (event) => {
      event.preventDefault();
      if (change((book) => make(book, field.value), field)) field.focus();
    },
  }, field, h("button", {}, label === "Add a permission" ? "Add" : label), error());
}

function field(label, input, hint = null) {
  return h("div", { className: "field" }, h("label", { htmlFor: input.id }, label), input,
    hint && h("p", { className: "quiet" }, hint), error());
}

function rank() {
  const { name } = state;
  const it = state.book.ranks[name];
  const isDefault = name === Perm.DEFAULT_RANK;
  const members = membersOf(name);
  const out = [];
  if (isDefault) {
    out.push(h("p", { className: "quiet" },
      "For every player without another rank. It has weight 0 and shows no badge."));
  } else {
    const badge = h("span", { className: "badge" }, it.title || "no badge");
    if (it.title && Perm.COLORS[it.color]) badge.style.color = Perm.COLORS[it.color];
    const colors = Object.keys(Perm.COLORS);
    // One this page does not know is kept.
    if (it.color && !Perm.COLORS[it.color]) colors.push(it.color);
    out.push(h("section", { className: "fields" },
      field("Name", h("input", {
        id: "name", value: it.name, spellcheck: false,
        onchange: (event) => change((book) => {
          const to = Perm.rankName(event.target.value);
          if (to === state.name) return;
          Perm.renameRank(book, state.name, to);
          state.name = to;
        }, event.target),
      })),
      field("Weight", h("input", {
        id: "weight", type: "number", min: 0, max: 255, value: it.weight,
        onchange: (event) => change((book) => {
          const weight = Number(event.target.value);
          if (event.target.value === "" || !Number.isInteger(weight) || weight < 0 || weight > 255) {
            throw new Error("The weight is a number from 0 to 255.");
          }
          book.ranks[state.name].weight = weight;
        }, event.target),
      }), "The higher one wins, and cannot be kicked by a lower one."),
      field("Badge in the game", h("input", {
        id: "badge", value: it.title, maxLength: Perm.MAX_TITLE, placeholder: "none",
        onchange: (event) => change((book) => {
          book.ranks[state.name].title = Perm.badgeTitle(event.target.value);
        }, event.target),
      })),
      field("Color", h("select", {
        id: "color",
        onchange: (event) => change((book) => {
          book.ranks[state.name].color = event.target.value;
        }, event.target),
      }, h("option", { value: "" }, "none"),
      colors.map((color) => h("option", { value: color, selected: color === it.color }, color)))),
      h("div", { className: "field check" },
        h("label", {}, h("input", {
          id: "hidden", type: "checkbox", checked: it.hidden,
          onchange: (event) => change((book) => {
            book.ranks[state.name].hidden = event.target.checked;
          }),
        }), " Hidden until the player shows it")),
      h("p", { className: "preview" }, h("span", { className: "quiet" }, "Looks like "), badge)));
  }
  out.push(permissions(it), parents("Inherits from", it.parents, name, "Also has everything these ranks have."));
  if (!isDefault) {
    out.push(h("section", {},
      h("h3", {}, "Players with this rank"),
      h("div", { className: "chips" }, members.length
        ? members.map(([id, user]) => colored(it.color,
          h("button", { className: "chip", onclick: () => open("user", id) }, user.nickname || id)))
        : h("p", { className: "quiet" }, "Nobody. Open a player to give it.")),
      h("div", { className: "buttons" }, h("button", {
        className: "danger",
        onclick: () => change((book) => Perm.deleteRank(book, state.name)),
      }, "Delete rank"))));
  }
  return out;
}

function player() {
  const id = state.name;
  const it = state.book.users[id];
  return [
    it.nickname ? h("p", { className: "quiet" }, id) : null,
    Perm.isNothing(it)
      ? h("p", { className: "note" }, "Give a rank or a permission. A player with neither is not kept.")
      : null,
    parents("Ranks", it.ranks, null, "Without one the player has default."),
    permissions(it, "They win over those of the ranks."),
    h("div", { className: "buttons" }, h("button", {
      className: "danger",
      onclick: () => change((book) => {
        delete book.users[id];
      }),
    }, "Remove player")),
  ];
}

/** Ranks somebody has, or a rank inherits from. */
function parents(title, names, self, hint) {
  const key = state.kind === "rank" ? "parents" : "ranks";
  const free = ranksInOrder().map((rank) => rank.name).filter((name) =>
    !names.includes(name) && name !== self && !(state.kind === "user" && name === Perm.DEFAULT_RANK));
  const holder = (book) => (state.kind === "rank" ? book.ranks : book.users)[state.name];
  return h("section", {},
    h("h3", {}, title), h("p", { className: "quiet" }, hint),
    h("div", { className: "chips" },
      names.map((name) => colored(state.book.ranks[name].color, h("span", { className: "chip" }, name,
        h("button", {
          ariaLabel: `Remove ${name}`,
          onclick: () => change((book) => {
            holder(book)[key] = names.filter((other) => other !== name);
          }),
        }, "×")))),
      free.length ? h("select", {
        ariaLabel: `${title}: add a rank`,
        onchange: (event) => change((book) => {
          holder(book)[key].push(event.target.value);
        }),
      }, h("option", { value: "" }, "Add a rank…"), free.map((name) => h("option", { value: name }, name))) : null));
}

function permissions(it, hint = null) {
  const holder = (book) => (state.kind === "rank" ? book.ranks : book.users)[state.name];
  const names = Object.keys(it.entries).sort(byName);
  const choice = (name, given, label) => h("button", {
    className: given ? "allow" : "deny", ariaPressed: String(it.entries[name] === given),
    onclick: () => it.entries[name] !== given && change((book) => {
      holder(book).entries[name] = given;
    }),
  }, label);
  return h("section", {},
    h("h3", {}, "Permissions"), hint && h("p", { className: "quiet" }, hint),
    names.length ? h("ul", { className: "permissions" }, names.map((name) => h("li", { className: `piece ${it.entries[name] ? "allowed" : "denied"}` },
      h("code", {}, Perm.show(name)),
      h("span", { className: "choice", role: "group", ariaLabel: Perm.show(name) },
        choice(name, true, "Allowed"), choice(name, false, "Denied")),
      h("button", {
        ariaLabel: `Remove ${Perm.show(name)}`, className: "remove",
        onclick: () => change((book) => {
          delete holder(book).entries[name];
        }),
      }, "×")))) : h("p", { className: "quiet" }, "None of its own."),
    adder("Add a permission", "ra.Noclip, myplugin.*, …", (book, text) => {
      const name = Perm.newPermission(text);
      if (name in it.entries) throw new Error(`${Perm.show(name)} is in the list already.`);
      holder(book).entries[name] = true;
    }, { list: "known", id: "permission" }),
    h("p", { className: "quiet" },
      h("code", {}, "ra.*"), " is all of the Remote Admin, ", h("code", {}, ".*"), " all of the plugins."));
}

// ---- the end ----

async function finish() {
  const changed = Perm.changes(state.opened, Perm.withoutNothing(state.book));
  const line = await Perm.toLine(state.book);
  const command = `perm import ${line} confirm`;
  const text = h("textarea", { readOnly: true, rows: 5, value: command, ariaLabel: "Command", spellcheck: false });
  const copy = h("button", {
    className: "main",
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(command);
      } catch {
        // Not there when the page was opened as a file.
        text.select();
        document.execCommand("copy");
      }
      copy.textContent = "Copied";
    },
  }, "Copy");
  show(
    h("h2", {}, "Type this in the server console"),
    text,
    line.length > Perm.LINE_FOR_TERMINAL
      ? h("p", { className: "note" }, `It has ${command.length} characters, and a Linux terminal takes about 4000 at once. Use the console of a game panel.`)
      : null,
    h("p", {}, "It replaces everything the server has now, also what was changed there since the export. What was there is saved first."),
    h("p", { className: "quiet" }, "It has user IDs in it, so do not post it."),
    h("h3", {}, changed.length ? count(changed.length, "change") : "Nothing was changed"),
    changed.length ? h("ul", { className: "changes" }, changed.map((what) => h("li", {}, what))) : null,
    h("div", { className: "buttons" }, copy, h("button", { onclick: () => dialog.close() }, "Back")));
  copy.focus();
}

function leave() {
  if (!isChanged()) return start();
  show(
    h("h2", {}, "Leave without the changes?"),
    h("p", {}, "They are only in this tab and will be lost."),
    h("div", { className: "buttons" },
      h("button", {
        className: "danger",
        onclick: () => {
          dialog.close();
          state.book = null;
          start();
        },
      }, "Leave"),
      h("button", { onclick: () => dialog.close() }, "Back")));
}

function show(...inside) {
  dialog.replaceChildren(...inside.filter(Boolean));
  dialog.showModal();
}

window.addEventListener("beforeunload", (event) => {
  if (state.book && isChanged()) event.preventDefault();
});
start();
