/* Tweespan – schermen en formulieren. Alle tekst gaat via textContent: ingevoerde tekst wordt nooit als HTML gelezen. */
(function () {
  "use strict";
  const C = Core, K = Koppel, $ = s => document.querySelector(s), SLEUTEL = "tweespan-1";

  /* ---------- hulpjes ---------- */
  const SVG = new Set(["svg", "path", "circle", "g", "clipPath", "defs"]);
  function h(tag, attrs, ...kids) {
    const el = SVG.has(tag) ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "value" || k === "checked") el[k] = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...kids.flat(3).filter(x => x !== null && x !== undefined && x !== false));
    return el;
  }
  const PAD = {
    dag: "M5 5h14v15H5zM5 10h14M9 3v4M15 3v4M9 15l2 2 4-4", maand: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M9.3 10v10M14.7 10v10M4 15h16",
    taken: "M4 6l1.5 1.5L8 5M4 12.5L5.5 14 8 11.5M4 19l1.5 1.5L8 18M12 6.5h8M12 13h8M12 19.5h8", plus: "M12 5v14M5 12h14", vink: "M5 12.5l4.5 4.5L19 7.5",
    links: "M14.5 5l-7 7 7 7", rechts: "M9.5 5l7 7-7 7", kruis: "M6 6l12 12M18 6L6 18",
    installeer: "M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14", deel: "M12 15V3.5M8 7l4-4 4 4M8 10.5H5.5v10h13v-10H16",
    regel: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5",
  };
  const ic = n => h("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: PAD[n] }));
  const fmt = o => { const f = new Intl.DateTimeFormat("nl-BE", Object.assign({ timeZone: "UTC" }, o)); return iso => f.format(new Date(iso + "T12:00:00Z")); };
  const F = { weekdag: fmt({ weekday: "long" }), dagmaand: fmt({ day: "numeric", month: "long" }), vol: fmt({ weekday: "long", day: "numeric", month: "long" }),
    voljaar: fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" }), kort: fmt({ weekday: "short", day: "numeric", month: "short" }), maand: fmt({ month: "long" }) };
  const vandaag = () => C.lokaal(new Date());
  const datumTekst = d => {
    const n = C.verschil(vandaag(), d);
    return n === 0 ? "vandaag" : n === 1 ? "morgen" : n === -1 ? "gisteren" : d.slice(0, 4) === vandaag().slice(0, 4) ? F.kort(d) : F.kort(d) + " " + d.slice(0, 4);
  };
  const EENHEID = { d: ["dag", "dagen"], w: ["week", "weken"], m: ["maand", "maanden"], y: ["jaar", "jaar"] };
  const ritme = r => (r.n === 1 ? (r.f === "y" ? "elk jaar" : "elke " + EENHEID[r.f][0]) : `om de ${r.n} ${EENHEID[r.f][1]}`);
  const meervoud = (n, een, meer) => `${n} ${n === 1 ? een : meer}`;

  /* ---------- toestand ---------- */
  let S = { me: null, link: null, cursor: 0, tip: true }, store, sync = null, opslagOk = true;
  function laad() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(SLEUTEL)); } catch (e) { /* leeg of beschadigd */ }
    if (d && typeof d === "object") {
      S = { me: d.me === "a" || d.me === "b" ? d.me : null, link: d.link ? K.vanCode(K.naarCode(d.link)) : null, cursor: +d.cursor || 0, tip: d.tip !== false };
    }
    store = new C.Store(d && d.store);
    store.ruimOp(vandaag());
  }
  function bewaar() {
    try { localStorage.setItem(SLEUTEL, JSON.stringify(Object.assign({ store }, S))); opslagOk = true; }
    catch (e) { if (opslagOk) meld("Bewaren lukt niet: de opslag van je browser is vol of geblokkeerd."); opslagOk = false; }
  }
  const ui = { scherm: "vandaag", filter: "", dag: vandaag(), maand: vandaag().slice(0, 7), nu: vandaag() };
  const naam = w => (w === "ab" ? "Samen" : store.namen()[w]);

  /* Voert een wijziging uit, bewaart, verstuurt, en biedt "Ongedaan maken" aan. */
  function doe(fn, tekst) {
    const voor = new Map(), zet = store.zet;
    store.zet = function (id, k, v) { if (!voor.has(id)) voor.set(id, { k, v: store.recs[id] ? store.recs[id].v : null }); return zet.call(store, id, k, v); };
    try { fn(); } finally { delete store.zet; }
    na();
    if (!tekst) return;
    const toen = new Map([...voor.keys()].map(id => [id, store.recs[id]]));
    meld(tekst, "Ongedaan maken", () => {
      for (const [id, o] of voor) if (store.recs[id] === toen.get(id)) store.zet(id, o.k, o.v);
      na();
    });
  }
  const na = () => { bewaar(); teken(); if (sync) sync.stuur(); };

  let meldT;
  function meld(tekst, knop, actie) {
    clearTimeout(meldT); const m = $("#melding");
    const weg = () => m.replaceChildren();
    m.replaceChildren(h("div", {}, h("span", {}, tekst), knop && h("button", { onclick: () => { weg(); actie(); } }, knop)));
    // een open venster ligt boven alles: zet de melding daar dan in
    (document.querySelector("dialog[open]:last-of-type") || document.body).append(m);
    meldT = setTimeout(weg, knop ? 8000 : 5000);
  }

  /* ---------- synchronisatie ---------- */
  function startSync() {
    if (sync) sync.stop();
    sync = null; if (!S.link) return;
    sync = new K.Sync({ link: S.link, store, cursor: S.cursor, bewaar: c => { S.cursor = c; bewaar(); },
      bijWijziging: () => teken(), bijStand: s => { kop(); if (s === "ok" && !S.me) kiesWie(); } });
    sync.start().catch(() => sync && sync.zetStand("fout"));
  }
  function standTekst() {
    const n = Object.keys(store.dirty).length;
    if (!sync) return null;
    if (sync.stand === "fout") return ["fout", "Geen toegang"];
    if (sync.stand === "ok") return n ? ["verbinden", "Versturen"] : ["ok", "Gelijk"];
    if (sync.stand === "offline") return ["offline", n ? `Offline, ${n} te versturen` : "Offline"];
    return ["verbinden", "Verbinden"];
  }

  /* ---------- tekenen ---------- */
  const merkWie = w => h("svg", { class: "wie", viewBox: "0 0 34 22", role: "img", "aria-label": w === "ab" ? "Samen" : "Voor " + naam(w) },
    h("circle", { cx: 11.5, cy: 11, r: 9.5, class: w !== "b" && "va" }), h("circle", { cx: 22.5, cy: 11, r: 9.5, class: w !== "a" && "vb" }),
    w === "ab" && h("path", { class: "vab", d: "M17 3.25a9.5 9.5 0 0 1 0 15.5a9.5 9.5 0 0 1 0-15.5z" }));
  const vennTekening = f => h("svg", { viewBox: "0 0 320 190", "aria-hidden": "true" },
    h("circle", { cx: 97, cy: 95, r: 93, class: "ca" + (f && f !== "a" ? " flets" : "") }), h("circle", { cx: 223, cy: 95, r: 93, class: "cb" + (f && f !== "b" ? " flets" : "") }),
    h("path", { class: "cab" + (f && f !== "ab" ? " flets" : ""), d: "M160 26.6a93 93 0 0 1 0 136.8a93 93 0 0 1 0-136.8z" }));

  function kop() {
    const st = standTekst();
    $("#top").replaceChildren(...[h("h1", {}, "Tweespan"),
      st && h("button", { class: "stand " + st[0], onclick: instellingen, "aria-label": "Synchronisatie: " + st[1] }, h("i"), h("span", {}, st[1])),
      kanInstalleren() && h("button", { class: "installeer" + (st ? " smal" : ""), "aria-label": "Installeren", onclick: installeer }, ic("installeer"), h("span", {}, "Installeren")),
      h("button", { class: "icoon", "aria-label": "Instellingen", onclick: instellingen }, ic("regel"))].filter(Boolean));
  }
  function nav() {
    const n = C.takenlijst(store, vandaag()).laat.length;
    const t = (id, tekst, i, tel) => h("button", { "aria-current": ui.scherm === id && "page", "data-s": id, onclick: () => ga(id) }, ic(i), tekst, tel ? h("span", { class: "tel", "aria-label": tel + " te laat" }, tel) : null);
    $("#nav").replaceChildren(t("vandaag", "Vandaag", "dag"), t("agenda", "Agenda", "maand"), t("taken", "Taken", "taken", n),
      h("button", { class: "nieuw", onclick: () => formulier(null, ui.scherm === "taken" ? "task" : "ev") }, ic("plus"), "Nieuw"));
  }
  function ga(id) { ui.scherm = id; ui.filter = ""; if (id === "agenda") { ui.dag = vandaag(); ui.maand = ui.dag.slice(0, 7); } teken(); scrollTo(0, 0); $("#scherm").focus({ preventScroll: true }); }

  /* Hertekent het scherm en houdt de focus en open lijsten waar ze waren. */
  function teken() {
    ui.nu = vandaag();
    const open = new Set([...document.querySelectorAll("#scherm details[open]")].map(d => d.id));
    const a = document.activeElement, f = a && a.closest("#scherm, #nav") && a.dataset && (a.dataset.f || a.dataset.s);
    kop(); nav();
    $("#scherm").replaceChildren(...[{ vandaag: tekenVandaag, agenda: tekenAgenda, taken: tekenTaken }[ui.scherm]()].flat(3).filter(Boolean));
    for (const id of open) { const d = document.getElementById(id); if (d) d.open = true; }
    if (f) { const e = document.querySelector(`[data-f="${f}"], [data-s="${f}"]`); if (e) e.focus({ preventScroll: true }); }
  }

  function rijEv(o, dag) {
    const it = o.it, nachts = it.to && it.to <= it.from;
    const uur = it.allDay ? ["hele", "dag"] : [it.from, it.to];
    const extra = [it.place, o.eind > o.date && `dag ${C.verschil(o.date, dag) + 1} van ${C.verschil(o.date, o.eind) + 1}`, nachts && "tot de volgende dag", naam(o.who)];
    return h("li", { class: "rij" }, h("span", { class: "uur" }, uur[0], uur[1] && h("small", {}, uur[1])),
      h("button", { class: "tekst", "data-f": `e-${it.id}-${dag}`, onclick: () => formulier(o, "ev") }, h("b", {}, it.title), h("small", {}, extra.filter(Boolean).join(" · ")), notitie(it)), merkWie(o.who));
  }
  const notitie = it => it.note && h("small", { class: "notitie" }, it.note.split("\n")[0]);
  function rijTaak(o, metDatum) {
    const it = o.it, klaar = !!o.done;
    const extra = klaar ? [`door ${o.done.by === "ab" ? "jullie samen" : naam(o.done.by)}`, metDatum && datumTekst(C.lokaal(new Date(o.done.at)))]
      : [metDatum && o.date && datumTekst(o.date), it.rec && ritme(it.rec), naam(o.who) + (it.who === "turn" ? " aan de beurt" : "")];
    return h("li", { class: "rij" + (klaar ? " klaar" : "") },
      h("button", { class: "vink", role: "checkbox", "aria-checked": String(klaar), "aria-label": it.title + " gedaan", "data-f": `v-${it.id}-${o.date}`, onclick: () => vink(o) }, h("span", {}, ic("vink"))),
      h(o.weg ? "div" : "button", { class: "tekst", "data-f": `t-${it.id}-${o.date}`, onclick: !o.weg && (() => formulier(o, "task")) }, h("b", {}, it.title), h("small", {}, extra.filter(Boolean).join(" · ")), notitie(it)), merkWie(klaar ? o.done.by : o.who));
  }
  let laatst = { id: "", date: "", t: 0 };
  function vink(o) {
    // dubbeltik: na de eerste tik staat op dezelfde plek al de volgende keer; die niet mee afvinken
    if (laatst.id === o.it.id && laatst.date !== o.date && Date.now() - laatst.t < 1500) return;
    laatst = { id: o.it.id, date: o.date, t: Date.now() };
    const id = o.done ? o.done.rid : C.vinkId(o.it, o.date);
    if (store.get(id, "done")) return doe(() => store.wis(id), o.weg ? "Verwijderd" : "Staat weer open");
    doe(() => store.zet(id, "done", { id: o.it.id, date: o.date, title: o.it.title, by: o.who === "ab" ? "ab" : S.me || o.who, at: Date.now() }), `${o.it.title} is gedaan`);
  }
  const lijst = (rijen, leeg) => (rijen.length ? h("ul", { class: "lijst" }, rijen) : leeg ? h("p", { class: "leeg" }, leeg) : null);
  const past = o => !ui.filter || o.who === ui.filter;

  function tekenVandaag() {
    const nu = ui.nu, per = C.periode(store, nu, C.plusDagen(nu, 7)), t = C.takenlijst(store, nu), hier = per[nu];
    const klaar = hier.task.filter(o => o.done), open = hier.task.filter(o => !o.done);
    const tel = { a: 0, b: 0, ab: 0 };
    for (const o of [...hier.ev, ...open, ...t.laat]) tel[o.who]++;
    const knop = w => h("button", { class: w + (ui.filter && ui.filter !== w ? " flets" : ""), "data-f": "venn-" + w, "aria-pressed": String(ui.filter === w),
      "aria-label": `${naam(w)}: ${tel[w]} open vandaag. Toon alleen deze.`, onclick: () => { ui.filter = ui.filter === w ? "" : w; teken(); } }, tel[w]);
    const taken = [...open, ...klaar].filter(past), ev = hier.ev.filter(past), laat = t.laat.filter(past);
    const komend = [];
    for (let i = 1; i <= 7; i++) {
      const d = C.plusDagen(nu, i), ev2 = per[d].ev.filter(past).filter(o => i === 1 || o.date === d), ta = per[d].task.filter(o => !o.done && past(o) && !(o.it.rec && o.it.rec.f === "d" && o.it.rec.n === 1));
      if (ev2.length || ta.length || C.feestdag(d)) komend.push(h("div", { class: "rijdag" }, h("h3", {}, (i === 1 ? "morgen, " : "") + F.vol(d) + (C.feestdag(d) ? ` (${C.feestdag(d)})` : "")), lijst([...ev2.map(o => rijEv(o, d)), ...ta.map(o => rijTaak(o))])));
    }
    const partner = S.me ? naam(C.ander(S.me)) : "je partner";
    return h("div", { class: "naast" }, h("div", {},
      h("h2", { class: "datum" }, F.weekdag(nu), " ", h("small", {}, F.dagmaand(nu) + (C.feestdag(nu) ? `, ${C.feestdag(nu)}` : ""))),
      h("div", { class: "venn", role: "group", "aria-label": "Open vandaag, per persoon" }, vennTekening(ui.filter), h("div", { class: "venn-knoppen" }, knop("a"), knop("ab"), knop("b"))),
      h("div", { class: "venn-namen", "aria-hidden": "true" }, h("span", {}, naam("a")), h("span", {}, "Samen"), h("span", {}, naam("b"))), h("p", { class: "venn-uitleg", "aria-hidden": "true" }, "nog open vandaag")),
    h("div", {},
      laat.length ? h("section", { class: "laat" }, h("h2", {}, "Te laat"), lijst(laat.map(o => rijTaak(o, true)))) : null,
      h("section", {}, h("h2", {}, "Afspraken"), lijst(ev.map(o => rijEv(o, nu)), "Geen afspraken vandaag.")),
      h("section", {}, h("h2", {}, "Taken", taken.length ? h("small", {}, `${taken.filter(o => o.done).length} van ${taken.length} gedaan`) : null), lijst(taken.map(o => rijTaak(o)), "Geen taken vandaag.")),
      !S.link && S.tip && h("div", { class: "tip" }, h("b", {}, "Nog niet gedeeld"), h("p", {}, `Koppel de gsm van ${partner}, dan zien jullie allebei hetzelfde.`),
        h("div", { class: "knoppen" }, h("button", { class: "knop hoofd", onclick: koppelen }, "Koppelen"), h("button", { class: "knop", onclick: () => { S.tip = false; bewaar(); teken(); meld("Koppelen kan later via Instellingen."); } }, "Later"))),
      h("section", {}, h("h2", {}, "Komende week"), komend.length ? komend : h("p", { class: "leeg" }, "Nog niets gepland."))));
  }

  function tekenAgenda() {
    const eerste = ui.maand + "-01", start = C.plusDagen(eerste, -C.weekdag(eerste)), laatste = C.plusDagen(C.plusMaanden(eerste, 1), -1);
    const einde = C.plusDagen(laatste, 6 - C.weekdag(laatste)), per = C.periode(store, start, einde);
    const spring = n => { const m = C.plusMaanden(eerste, n); if (!C.isDatum(m)) return; ui.maand = m.slice(0, 7); ui.dag = ui.maand === vandaag().slice(0, 7) ? vandaag() : ""; teken(); };
    const cellen = [];
    for (let d = start; d <= einde; d = C.plusDagen(d, 1)) {
      const p = per[d], dag = d, feest = C.feestdag(d), alles = [...p.ev.map(o => ["", o]), ...p.task.map(o => [" t" + (o.done ? " klaar" : ""), o])];
      cellen.push(h("button", { class: "cel" + (d.slice(0, 7) !== ui.maand ? " buiten" : "") + (d === ui.nu ? " vandaag" : "") + (feest ? " feest" : ""), "data-f": "c-" + d, "data-d": d,
        "aria-pressed": String(d === ui.dag), "aria-current": d === ui.nu && "date",
        "aria-label": [F.vol(d), feest, p.ev.length && meervoud(p.ev.length, "afspraak", "afspraken"), p.task.length && meervoud(p.task.length, "taak", "taken")].filter(Boolean).join(", "),
        onclick: () => { ui.dag = dag; ui.maand = dag.slice(0, 7); teken(); } },
      h("span", { class: "nr" }, +d.slice(8)), h("span", { class: "merken" }, alles.slice(0, alles.length > 4 ? 3 : 4).map(([k, o]) => h("i", { class: `merk ${o.who}${k}` })), alles.length > 4 && h("i", { class: "merk t klaar" }))));
    }
    const weken = []; for (let i = 0; i < cellen.length; i += 7) weken.push(h("div", { class: "week" }, cellen.slice(i, i + 7)));
    let x0 = null, y0 = 0;
    const p = per[ui.dag], feest = ui.dag && C.feestdag(ui.dag);
    // geen dag gekozen: alle afspraken van de maand onder elkaar (een reis telt op haar eerste dag)
    const maandlijst = () => Object.keys(per).filter(d => d.slice(0, 7) === ui.maand).map(d => [d, per[d].ev.filter(o => o.date === d || d === eerste)]).filter(([, l]) => l.length)
      .map(([d, l]) => h("div", { class: "rijdag" }, h("h3", {}, F.vol(d)), lijst(l.map(o => rijEv(o, d)))));
    return h("div", { class: "naast" }, h("div", {},
      h("div", { class: "maandkop" }, h("h2", {}, F.maand(eerste), " ", h("small", {}, ui.maand.slice(0, 4))),
        ui.maand !== ui.nu.slice(0, 7) && h("button", { class: "nu", "aria-label": "Naar vandaag", onclick: () => ga("agenda") }, "Vandaag"),
        h("button", { class: "icoon", "aria-label": "Vorige maand", "data-f": "vorige", onclick: () => spring(-1) }, ic("links")), h("button", { class: "icoon", "aria-label": "Volgende maand", "data-f": "volgende", onclick: () => spring(1) }, ic("rechts"))),
      h("div", { class: "maand", ontouchstart: e => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; },
        ontouchend: e => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null; if (Math.abs(dx) > 55 && Math.abs(dx) > 2 * Math.abs(dy)) { if (e.cancelable) e.preventDefault(); spring(dx < 0 ? 1 : -1); } } },
        h("div", { class: "week namen", "aria-hidden": "true" }, ["ma", "di", "wo", "do", "vr", "za", "zo"].map(w => h("span", {}, w))), weken),
      h("div", { class: "legende", "aria-hidden": "true" }, h("span", {}, h("i", { class: "merk" }), "afspraak"), h("span", {}, h("i", { class: "merk t" }), "taak"), h("span", {}, "blauw, geel of groen: voor wie"))),
    !ui.dag ? h("div", {}, h("h2", { class: "dagkop" }, `Afspraken in ${F.maand(eerste)}`), ((l) => (l.length ? l : h("p", { class: "leeg" }, "Nog geen afspraken in deze maand.")))(maandlijst())) :
    h("div", {}, h("h2", { class: "dagkop" }, F.vol(ui.dag), feest && h("small", {}, feest)),
      lijst([...p.ev.map(o => rijEv(o, ui.dag)), ...p.task.map(o => rijTaak(o))], "Niets gepland op deze dag."),
      h("button", { class: "link", onclick: () => formulier(null, "ev") }, "Iets toevoegen op deze dag"), h("button", { class: "link hele-maand", onclick: () => { ui.dag = ""; teken(); } }, "Alle afspraken van de maand")));
  }

  function tekenTaken() {
    const t = C.takenlijst(store, ui.nu), v = C.verdeling(t.klaar), som = v.a + v.b;
    const groep = (k, titel, cls) => { const r = t[k].filter(past); return r.length ? h("section", { class: cls }, h("h2", {}, titel), lijst(r.map(o => rijTaak(o, true)))) : null; };
    const f = (w, tekst) => h("button", { class: w, "data-f": "filter-" + w, "aria-pressed": String(ui.filter === w), onclick: () => { ui.filter = w; teken(); } }, tekst);
    const groepen = [groep("laat", "Te laat", "laat"), groep("vandaag", "Vandaag"), groep("week", "Komende 7 dagen"), groep("later", "Later"), groep("los", "Zonder datum")].filter(Boolean);
    const balk = v.a ? h("i", { class: "a" }) : null, balk2 = v.b ? h("i", { class: "b" }) : null;
    if (balk) balk.style.flexGrow = v.a; if (balk2) balk2.style.flexGrow = v.b;
    const klaar = t.klaar.filter(past);
    return [h("h2", { class: "titel" }, "Taken"), h("div", { class: "keuze", role: "group", "aria-label": "Toon taken van" }, f("", "Alles"), f("a", naam("a")), f("ab", "Samen"), f("b", naam("b"))),
      groepen.length ? groepen : h("p", { class: "leeg" }, ui.filter ? "Geen open taken in deze selectie." : "Geen open taken. Tik op Nieuw om er een toe te voegen."),
      som ? h("section", { class: "verdeling" }, h("h2", {}, "Wie deed wat"), h("div", { class: "balk", "aria-hidden": "true" }, balk, balk2), h("p", {}, h("span", {}, naam("a") + " ", h("b", {}, v.a)), h("span", {}, naam("b") + " ", h("b", {}, v.b))), h("small", {}, "Afgevinkt in de laatste 7 dagen. Samen gedaan telt voor allebei.")) : null,
      klaar.length ? h("details", { id: "klaar" }, h("summary", {}, `Afgevinkt (${klaar.length})`), lijst(klaar.map(o => rijTaak(o, true)))) : null];
  }

  /* ---------- vensters ---------- */
  function venster(titel, inhoud, opt = {}) {
    const d = h("dialog", { class: opt.vol && "vol", "aria-label": titel });
    d.sluit = async () => { if (!(opt.gewijzigd && opt.gewijzigd()) || (await vraag("Wijzigingen weggooien?", null, [["ja", "Weggooien", "rood"]], "Verder bewerken"))) d.close(); };
    d.append(...[!opt.vol && h("header", {}, h("h2", { tabindex: -1, autofocus: true }, titel), h("button", { class: "icoon", type: "button", "aria-label": "Sluiten", onclick: d.sluit }, ic("kruis"))), ...[inhoud].flat().filter(Boolean)].filter(Boolean));
    d.addEventListener("cancel", e => { if (e.target !== d) return; if (opt.vast) e.preventDefault(); else if (opt.gewijzigd && opt.gewijzigd()) { e.preventDefault(); d.sluit(); } });
    d.addEventListener("click", e => { if (e.target === d && !opt.vast && !(opt.gewijzigd && opt.gewijzigd())) d.close(); });
    d.addEventListener("close", () => { if (d.contains($("#melding"))) document.body.append($("#melding")); d.remove(); if (opt.bijSluiten) opt.bijSluiten(); });
    document.body.append(d); d.showModal();
    return d;
  }
  /* laat kiezen; geeft de gekozen waarde of null */
  const vraag = (titel, tekst, keuzes, terug = "Annuleren") => new Promise(ok => {
    let uit = null;
    const d = venster(titel, h("div", { class: "inhoud" }, tekst && h("p", {}, tekst), h("div", { class: "stapel" }, keuzes.map(([w, t, cls]) => h("button", { class: "knop " + (cls || ""), onclick: () => { uit = w; d.close(); } }, t)), h("button", { class: "knop", onclick: () => d.close() }, terug))), { bijSluiten: () => ok(uit) });
  });
  const veld = (label, invoer, extra) => h("label", { class: "veld" }, h("span", {}, label, extra && h("em", {}, " " + extra)), invoer);
  const keuze = (label, groep, opties, waarde, bij) => h("fieldset", { class: "veld" }, h("legend", {}, label), h("div", { class: "keuze" },
    opties.map(([w, t, cls]) => h("label", { class: cls }, h("input", { type: "radio", name: groep, value: w, checked: w === waarde, onchange: bij }), h("span", {}, t)))));

  const IDEEEN = [["Stofzuigen", "w1"], ["Vuilnis buitenzetten", "w1"], ["Was insteken", "w1"], ["Badkamer poetsen", "w1"], ["Boodschappen doen", "w1"], ["Bedden verversen", "w2"], ["Planten water geven", "w1"], ["Koelkast uitkuisen", "m1"], ["Strijken", "w1"], ["Ramen wassen", "m3"]];

  /* o = één keer van een item (of null voor nieuw), soort = "ev" of "task" */
  function formulier(o, soort) {
    const it = o && o.it, basis = ui.scherm === "agenda" ? ui.dag || ui.maand + "-01" : vandaag();
    const v = it ? Object.assign({}, it, { date: o.date, end: C.duur(it) ? o.eind : "" })
      : { title: "", note: "", place: "", date: basis, end: "", allDay: false, from: "", to: "", who: soort === "task" && S.me ? S.me : "ab", first: S.me || "a", rec: null };
    const r = v.rec, code = r ? r.f + r.n : "", vast = { "": "Niet", d1: "Elke dag", w1: "Elke week", w2: "Om de 2 weken", m1: "Elke maand", y1: "Elk jaar", x: "Aangepast…" };
    let aangeraakt = false, wieGekozen = false;
    const in_ = (naam, attrs) => h("input", Object.assign({ name: naam, autocomplete: "off" }, attrs));
    const e = {
      title: in_("title", { class: "groot", maxlength: 120, value: v.title, enterkeyhint: "done", required: true }), date: in_("date", { type: "date", value: v.date, min: "1900-01-01", max: "2999-12-31" }), end: in_("end", { type: "date", value: v.end, max: "2999-12-31" }),
      allDay: in_("allDay", { type: "checkbox", checked: v.allDay }), from: in_("from", { type: "time", value: v.from }), to: in_("to", { type: "time", value: v.to }),
      place: in_("place", { maxlength: 120, value: v.place || "" }), note: h("textarea", { name: "note", maxlength: 1000, value: v.note, rows: 3 }),
      rec: h("select", { name: "rec" }, Object.entries(vast).map(([w, t]) => h("option", { value: w }, t))),
      n: in_("n", { type: "number", min: 1, max: 99, inputmode: "numeric", value: r ? r.n : 3 }), f: h("select", { name: "f" }, ["d", "w", "m", "y"].map(w => h("option", { value: w }, EENHEID[w][1]))),
      until: in_("until", { type: "date", value: r ? r.until : "", max: "2999-12-31" }),
    };
    e.rec.value = code in vast ? code : "x"; e.f.value = r ? r.f : "m";
    const mis = h("p", { class: "misl", role: "alert" });
    const wieOpties = [["a", naam("a"), "a"], ["ab", "Samen", "ab"], ["b", naam("b"), "b"], ["turn", "Om beurten", "beurt"]];
    const wieVeld = keuze("Voor wie?", "who", wieOpties, v.who), eersteVeld = keuze("Wie begint?", "first", [["a", naam("a"), "a"], ["b", naam("b"), "b"]], v.first || "a");
    const soortVeld = !it && h("div", { class: "keuze", role: "group", "aria-label": "Soort" }, [["ev", "Afspraak"], ["task", "Taak"]].map(([w, t]) => h("button", { type: "button", "data-soort": w, onclick: () => { soort = w; if (!wieGekozen) wieVeld.querySelector(`[value=${w === "task" ? S.me || "ab" : "ab"}]`).checked = true; schik(); } }, t)));
    wieVeld.addEventListener("change", () => { wieGekozen = true; });
    const doorVeld = it && o.done && keuze("Gedaan door", "door", wieOpties.slice(0, 3), o.done.by);
    const chips = !it && h("div", { class: "chips", role: "group", "aria-label": "Ideeën" }, IDEEEN.map(([t, c]) => h("button", { type: "button", onclick: () => { aangeraakt = true; e.title.value = t; if (c in vast) e.rec.value = c; else { e.rec.value = "x"; e.f.value = c[0]; e.n.value = c.slice(1); } schik(); } }, t)));
    const vEnd = veld("Tot en met", e.end, "(mag leeg)"), vUur = h("div", { class: "twee" }, veld("Van", e.from), veld("Tot", e.to, "(mag leeg)")), vDag = h("label", { class: "schakel" }, h("span", {}, "Hele dag"), e.allDay);
    const vRec = veld("Herhalen", e.rec), vAangepast = h("div", { class: "twee" }, veld("Om de", e.n), veld("Eenheid", e.f)), vUntil = veld("Herhalen tot en met", e.until, "(mag leeg)"), vPlaats = veld("Plaats", e.place, "(mag leeg)");
    const vDatum = h("label", { class: "veld" }, h("span", {}, h("span", {}), h("em", {})), e.date);
    const form = h("form", { class: "inhoud", novalidate: true, id: "form", oninput: () => { aangeraakt = true; mis.textContent = ""; }, onchange: () => schik(), onsubmit: ev => { ev.preventDefault(); bewaren(); } },
      soortVeld, veld("Wat?", e.title), chips, doorVeld, wieVeld, eersteVeld, vDag, h("div", { class: "datums" }, vDatum, vEnd), vUur, vRec, vAangepast, vUntil, vPlaats, veld("Notitie", e.note, "(mag leeg)"));
    const gekozen = n => form.querySelector(`[name=${n}]:checked`).value;

    function schik() {
      const taak = soort === "task", rec = e.rec.value !== "" && !!e.date.value, beurt = wieVeld.querySelector(".beurt");
      if (soortVeld) for (const b of soortVeld.children) b.setAttribute("aria-pressed", String(b.dataset.soort === soort));
      if (chips) chips.hidden = !taak;
      beurt.hidden = !(taak && rec);
      if (beurt.hidden && beurt.firstChild.checked) wieVeld.querySelector("[value=ab]").checked = true;
      eersteVeld.hidden = beurt.hidden || gekozen("who") !== "turn";
      vDag.hidden = taak; vUur.hidden = taak || e.allDay.checked; vEnd.hidden = taak || !e.allDay.checked; vPlaats.hidden = taak;
      vDatum.parentNode.className = vEnd.hidden ? "" : "twee";
      vDatum.querySelector("span span").textContent = vEnd.hidden ? "Datum" : "Van"; vDatum.querySelector("em").textContent = taak ? " (mag leeg)" : "";
      vRec.hidden = !e.date.value; vAangepast.hidden = !rec || e.rec.value !== "x"; vUntil.hidden = !rec;
      d.querySelector("header h2").textContent = (it ? "" : "Nieuwe ") + (taak ? "taak" : "afspraak").replace(/^./, c => (it ? c.toUpperCase() : c));
      d.setAttribute("aria-label", d.querySelector("header h2").textContent);
    }
    function lees() {
      const taak = soort === "task", stop = (el, t) => { mis.textContent = t; el.focus(); return null; };
      if (!e.title.value.trim()) return stop(e.title, "Vul in wat je wil plannen.");
      if (e.date.validity.badInput || (e.date.value ? !C.isDatum(e.date.value) : !taak)) return stop(e.date, "Kies een geldige datum.");
      if (!taak && !e.allDay.checked && !C.isUur(e.from.value)) return stop(e.from, "Kies een beginuur, of zet ‘Hele dag’ aan.");
      if (!taak && e.allDay.checked && e.end.value && e.end.value < e.date.value) return stop(e.end, "De einddatum ligt vóór de begindatum.");
      if (!taak && e.allDay.checked && e.end.value && C.verschil(e.date.value, e.end.value) > 366) return stop(e.end, "Een afspraak kan hoogstens een jaar duren.");
      let rec = null;
      if (e.rec.value && e.date.value) {
        const x = e.rec.value === "x", n = x ? +e.n.value : +e.rec.value.slice(1);
        if (x && !(Number.isInteger(n) && n >= 1 && n <= 99)) return stop(e.n, "Kies een getal van 1 tot 99.");
        if (e.until.value && e.until.value < e.date.value) return stop(e.until, "De herhaling stopt vóór de eerste datum.");
        rec = { f: x ? e.f.value : e.rec.value[0], n, until: e.until.value };
      }
      return { title: e.title.value, note: e.note.value, date: e.date.value, rec, who: gekozen("who"), first: gekozen("first"), place: e.place.value, allDay: e.allDay.checked, from: e.from.value, to: e.to.value, end: e.allDay.checked ? e.end.value : "" };
    }
    const bijOpenen = () => JSON.stringify(lees());
    async function bewaren() {
      const n = lees(); if (!n) return;
      if (!it) {
        const id = store.nieuwId(); d.close();
        doe(() => store.zet(id, soort, n), (soort === "task" ? "Taak bewaard" : "Afspraak bewaard") + (n.date && n.date !== vandaag() ? ` op ${F.kort(n.date)}` : "")); return;
      }
      const door = doorVeld ? gekozen("door") : "", zetDoor = () => { const r = o.done && store.get(o.done.rid, "done"); if (r && door && r.by !== door) store.zet(o.done.rid, "done", Object.assign({}, r, { by: door })); };
      if (JSON.stringify(n) === eerst) { if (o.done && door !== o.done.by) doe(zetDoor, "Bewaard"); d.close(); return; }
      const ritmeVan = r => (r ? r.f + r.n : ""), zelfdeRitme = ritmeVan(n.rec) === ritmeVan(it.rec), zelfdeRec = JSON.stringify(n.rec) === JSON.stringify(it.rec);
      let hoe = "reeks";
      if (it.rec && !n.date) n.rec = null;
      if (it.rec && !zelfdeRitme) hoe = o.i > 0 ? "verder" : "reeks"; // een ander ritme begint altijd op de datum die je ziet
      else if (it.rec) {
        hoe = await vraag("Wat wil je aanpassen?", null, [zelfdeRec && ["een", "Alleen deze keer", "hoofd"], o.i > 0 && ["verder", "Deze en alle volgende keren"], ["reeks", "De hele reeks"]].filter(Boolean)); if (!hoe) return;
      }
      if (hoe === "een") {
        const id = store.nieuwId();
        doe(() => {
          zetDoor(); const done = o.done && store.get(o.done.rid, "done");
          store.zet(C.sleutel("skip", it.id, o.date), "skip", { id: it.id, date: o.date });
          store.zet(id, soort, Object.assign(n, { rec: null, who: n.who === "turn" ? C.wie(n, o.i) : n.who }));
          if (done) { store.zet(C.vinkId({ id }, ""), "done", Object.assign({}, done, { id, date: n.date })); store.wis(o.done.rid); }
        }, "Deze keer aangepast");
      } else if (hoe === "verder") {
        doe(() => { zetDoor(); C.splitsReeks(store, it.id, soort, o, n, store.nieuwId()); }, n.rec ? `Aangepast vanaf ${F.kort(n.date)}` : n.date ? `Nu eenmalig op ${F.kort(n.date)}` : "Nu eenmalig, zonder datum");
      } else {
        if (it.rec && zelfdeRitme) { // het formulier toont deze ene keer; verschuif de start van de reeks evenveel
          const begin = C.plusDagen(it.date, C.verschil(o.date, n.date));
          if (n.end) n.end = C.plusDagen(begin, C.verschil(n.date, n.end));
          n.date = begin;
        }
        // velden die hier niet veranderd zijn: behoud wat de partner er intussen van maakte
        const nu = store.get(it.id, soort), houd = velden => { if (nu && velden.every(f => JSON.stringify(n[f] || "") === JSON.stringify(it[f] || ""))) for (const f of velden) n[f] = nu[f]; };
        for (const groep of [["title"], ["note"], ["place"], ["who", "first"], ["date", "end", "rec"], ["allDay", "from", "to"]]) houd(groep);
        doe(() => { zetDoor(); C.bewaarReeks(store, it.id, soort, n); }, "Bewaard");
      }
      d.close();
    }
    async function verwijderen() {
      let hoe = "alles";
      if (it.rec) { hoe = await vraag("Wat wil je verwijderen?", null, [["een", "Alleen deze keer", "hoofd"], ["verder", "Deze en alle volgende keren"], ["alles", "De hele reeks", "rood"]]); if (!hoe) return; }
      if (hoe === "verder" && o.i === 0) hoe = "alles";
      doe(() => {
        if (hoe === "een") store.zet(C.sleutel("skip", it.id, o.date), "skip", { id: it.id, date: o.date });
        else if (hoe === "verder") C.stopReeks(store, it.id, soort, o);
        else store.wis(it.id);
      }, `${it.title} is verwijderd`);
      d.close();
    }
    const d = venster("Item", [form, h("div", { class: "fouten" }, mis), h("div", { class: "voet" }, it && h("button", { class: "knop rood", type: "button", onclick: verwijderen }, "Verwijderen"), h("button", { class: "knop hoofd", type: "submit", form: "form" }, "Bewaren"))], { gewijzigd: () => aangeraakt });
    schik(); const eerst = it ? bijOpenen() : ""; if (!it) e.title.focus();
  }

  /* ---------- koppelen ---------- */
  async function kopieer(t) {
    try { await navigator.clipboard.writeText(t); meld("Gekopieerd"); } catch (e) { meld("Kopiëren lukt niet. Selecteer de tekst en kopieer ze zelf."); }
  }
  const appAdres = () => location.href.split(/[?#]/)[0];
  const los = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

  /* ---------- installeren ---------- */
  /* Chrome en Edge geven een installatievenster dat wij mogen openen; op de iPhone kan dat niet en tonen we de stappen. */
  let installVraag = null, geinstalleerd = false;
  const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/.test(navigator.userAgent);
  const kanInstalleren = () => !los() && !geinstalleerd && /^https?:$/.test(location.protocol) && (!!installVraag || isApple || isAndroid);
  const installKnoppen = () => document.querySelectorAll(".installeer-knop").forEach(k => { k.hidden = !kanInstalleren(); });
  const installKnop = () => h("button", { class: "knop installeer-knop", type: "button", hidden: !kanInstalleren(), onclick: installeer }, "Installeren op dit toestel");
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); installVraag = e; kop(); installKnoppen(); });
  addEventListener("appinstalled", () => { geinstalleerd = true; installVraag = null; kop(); installKnoppen(); meld("Tweespan is geïnstalleerd. Open ze via het icoon."); });
  async function installeer() {
    if (installVraag) {
      const v = installVraag; installVraag = null; // elk venster kan maar één keer geopend worden
      try { await v.prompt(); await v.userChoice; } catch (e) { /* geweigerd door de browser: de knop toont daarna de stappen */ }
      kop(); installKnoppen(); return;
    }
    const stap = (...t) => h("li", {}, ...t), b = t => h("b", {}, t);
    const d = venster("Installeren", h("div", { class: "inhoud" },
      h("p", {}, "Zo komt Tweespan als app op je beginscherm."),
      h("ol", { class: "stappen" }, isApple
        ? [stap("Tik in Safari op de deelknop ", h("span", { class: "deel" }, ic("deel")), ". Zie je die niet, tik dan eerst op ", b("•••"), "."), stap("Scrol naar beneden en kies ", b("Zet op beginscherm"), "."), stap("Tik op ", b("Voeg toe"), "."), stap("Open Tweespan voortaan via het nieuwe icoon.")]
        : [stap("Tik in Chrome rechtsboven op het menu ", b("⋮"), "."), stap("Kies ", b("App installeren"), " of ", b("Toevoegen aan startscherm"), "."), stap("Open Tweespan voortaan via het nieuwe icoon.")]),
      isApple && h("p", { class: "uitleg" }, S.me ? "De app op je beginscherm begint leeg. Koppel ze met jullie code, of zet een back-up terug via Instellingen." : "Vul jullie namen pas daarna in: de app op je beginscherm bewaart haar gegevens apart van Safari."),
      h("div", { class: "stapel" }, h("button", { class: "knop hoofd", onclick: () => d.close() }, "Begrepen"))));
  }
  async function bezig(knop, fn) { const t = knop.textContent; knop.disabled = true; knop.textContent = "Even controleren…"; try { await fn(); } finally { knop.disabled = false; knop.textContent = t; } }

  function koppelen() {
    const url = h("input", { type: "url", inputmode: "url", autocapitalize: "off", autocomplete: "off", spellcheck: "false", placeholder: "https://…firebasedatabase.app" }), mis = h("p", { class: "misl", role: "alert" });
    const knop = h("button", { class: "knop hoofd", onclick: () => bezig(knop, async () => {
      mis.textContent = ""; const u = K.schoonUrl(url.value);
      if (!u) { mis.textContent = "Dit is geen adres van een Firebase-database. Het eindigt op firebasedatabase.app of firebaseio.com."; return; }
      const link = K.maakLink(u);
      try { await K.controleer(link); } catch (e) { mis.textContent = e.code ? e.message : "Er ging iets mis. Probeer opnieuw."; return; }
      for (const id in store.recs) store.dirty[id] = 1; // alles wat hier al staat, gaat mee
      S.link = link; S.cursor = 0; bewaar(); startSync(); teken(); d.close(); deelCode();
    }) }, "Controleren en koppelen");
    const d = venster("Gsm's koppelen", h("div", { class: "inhoud" },
      h("p", {}, "Eén van jullie doet dit één keer, met de handleiding op je pc ernaast. Daarna heeft de andere alleen een code nodig."),
      h("div", { class: "knoppen" }, h("button", { class: "knop", onclick: () => { d.close(); codeInvoeren(); } }, "Ik heb al een code")),
      h("ol", { class: "stappen" },
        h("li", {}, "Ga naar ", h("b", {}, "console.firebase.google.com"), ", meld je aan met een Google-account en maak een project."),
        h("li", {}, "Kies in het menu ", h("b", {}, "Realtime Database"), ", klik op Create Database, kies België (europe-west1) en dan ", h("b", {}, "locked mode"), "."),
        h("li", {}, "Open het tabblad ", h("b", {}, "Rules"), ", vervang alles door deze regels en klik op Publish.", h("div", { class: "knoppen" }, h("button", { class: "knop", onclick: () => kopieer(K.REGELS) }, "Regels kopiëren")), h("details", {}, h("summary", {}, "Regels tonen"), h("pre", { class: "code" }, K.REGELS))),
        h("li", {}, "Ga naar het tabblad ", h("b", {}, "Data"), ", kopieer het adres bovenaan en plak het hier.", veld("Adres van de database", url))),
      mis, h("div", { class: "stapel" }, knop)));
  }
  function deelCode() {
    const code = K.naarCode(S.link), link = appAdres() + "#koppel=" + code;
    const tekst = `Onze gedeelde agenda: ${link}\n\nZet de app op je beginscherm, open ze daar en plak dit hele bericht bij ‘Ik heb een koppelcode’.`;
    const d = venster("Koppelcode delen", h("div", { class: "inhoud" }, h("p", {}, "Stuur dit bericht naar je partner. Die zet de app op het beginscherm, opent ze daar en plakt het bericht."),
      h("div", { class: "code", id: "koppelcode" }, link), h("p", { class: "uitleg" }, "Wie deze code heeft, kan jullie agenda lezen en aanpassen. Deel ze met niemand anders."),
      h("div", { class: "stapel" }, navigator.share && h("button", { class: "knop hoofd", onclick: () => navigator.share({ text: tekst }).catch(() => {}) }, "Delen"), h("button", { class: "knop" + (navigator.share ? "" : " hoofd"), onclick: () => kopieer(tekst) }, "Bericht kopiëren"), h("button", { class: "knop", onclick: () => d.close() }, "Klaar"))));
  }
  function codeInvoeren(begin) {
    const t = h("textarea", { value: begin || "", rows: 4, autocapitalize: "off", autocomplete: "off", spellcheck: "false" }), mis = h("p", { class: "misl", role: "alert" });
    const knop = h("button", { class: "knop hoofd", onclick: () => bezig(knop, async () => {
      mis.textContent = ""; const link = K.vanCode(t.value);
      if (!link) { mis.textContent = "Hier staat geen volledige koppelcode in. Plak het hele bericht van je partner."; return; }
      if (store.lijst("ev").length + store.lijst("task").length && !(await vraag("Gegevens vervangen?", "Wat nu op dit toestel staat, wordt vervangen door de agenda van je partner.", [["ja", "Vervangen", "hoofd"]]))) return;
      try { await K.controleer(link); } catch (e) { mis.textContent = e.code ? e.message : "Er ging iets mis. Probeer opnieuw."; return; }
      if (sync) sync.stop();
      store = new C.Store({ by: store.by }); S = { me: null, link, cursor: 0, tip: false }; bewaar(); startSync(); teken();
      document.querySelectorAll("dialog").forEach(x => x.close());
    }) }, "Koppelen");
    venster("Koppelcode invoeren", h("div", { class: "inhoud" }, begin && !los() && h("div", { class: "tip" }, h("b", {}, "Gebruik je een gsm?"), h("p", {}, "Installeer de app eerst. Kopieer daarna de code, open Tweespan via het nieuwe icoon en plak ze daar."), h("div", { class: "knoppen" }, installKnop(), h("button", { class: "knop", onclick: () => kopieer(begin) }, "Code kopiëren"))),
      veld("Plak het bericht of de code", t), mis, h("div", { class: "stapel" }, knop)));
  }
  let kiesOpen = false;
  function kiesWie(uitleg = "De gsm's zijn gekoppeld. Kies wie dit toestel gebruikt.") {
    if (kiesOpen) return; kiesOpen = true;
    const kies = w => { S.me = w; bewaar(); d.close(); teken(); };
    const d = venster("Wie ben jij?", h("div", { class: "inhoud welkom" }, vennTekening(), h("h2", {}, "Wie ben jij?"), h("p", { class: "uitleg" }, uitleg),
      h("div", { class: "stapel" }, h("button", { class: "knop hoofd", onclick: () => kies("a") }, naam("a")), h("button", { class: "knop hoofd", onclick: () => kies("b") }, naam("b")))), { vol: true, vast: true, bijSluiten: () => { kiesOpen = false; } });
  }

  /* ---------- eerste start en instellingen ---------- */
  function welkom() {
    const a = h("input", { maxlength: 20, autocomplete: "off", name: "a" }), b = h("input", { maxlength: 20, autocomplete: "off", name: "b" }), mis = h("p", { class: "misl", role: "alert" });
    const d = venster("Welkom bij Tweespan", h("form", { class: "inhoud welkom", novalidate: true, onsubmit: e => {
      e.preventDefault(); const x = a.value.trim(), y = b.value.trim();
      if (!x || !y) { mis.textContent = "Vul allebei de namen in."; (x ? b : a).focus(); return; }
      store.zet("cfg", "cfg", { a: x, b: y }); S.me = "a"; d.close(); na();
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } }, vennTekening(), h("h2", {}, "Tweespan"), h("p", { class: "uitleg" }, "Jullie afspraken en het huishouden op één plek. Wat groen is, doen jullie samen."),
      h("div", { class: "twee" }, veld("Jouw naam", a), veld("Naam partner", b)), mis,
      h("div", { class: "stapel" }, h("button", { class: "knop hoofd", type: "submit" }, "Beginnen"), h("button", { class: "knop", type: "button", onclick: () => codeInvoeren() }, "Ik heb een koppelcode"), installKnop())), { vol: true, vast: true });
  }
  function exporteer() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ app: "tweespan", versie: 1, recs: store.recs }, null, 1)], { type: "application/json" }));
    const a = h("a", { href: url, download: `tweespan-${vandaag()}.json` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function importeer(bestand) {
    let recs;
    try { const d = JSON.parse(await bestand.text()); if (d.app !== "tweespan") throw 0; recs = Object.values(d.recs).map(C.schoonRecord).filter(Boolean); } catch (e) { return meld("Dit is geen back-up van Tweespan."); }
    const n = recs.filter(r => r.v && (r.k === "ev" || r.k === "task")).length;
    if (!(await vraag("Back-up terugzetten?", `De back-up bevat ${meervoud(n, "item", "items")}. Items die intussen gewijzigd of gewist zijn, krijgen weer de inhoud van de back-up${S.link ? ", ook bij je partner" : ""}. Items die later zijn toegevoegd, blijven staan.`, [["ja", "Terugzetten", "hoofd"]]))) return;
    const namen = JSON.stringify(store.namen());
    doe(() => C.zetTerug(store, recs), "Back-up teruggezet");
    if (JSON.stringify(store.namen()) !== namen) { document.querySelectorAll("dialog").forEach(x => x.close()); kiesWie("De namen komen uit de back-up. Kies wie dit toestel gebruikt."); }
  }
  function instellingen() {
    const n = store.namen(), st = standTekst();
    const nm = w => h("input", { maxlength: 20, value: n[w], autocomplete: "off", onchange: e => { const t = e.target.value.trim(); if (!t) { e.target.value = store.namen()[w]; return; } doe(() => store.zet("cfg", "cfg", Object.assign({}, store.namen(), { [w]: t }))); d.querySelector(`[name=me][value=${w}] + span`).textContent = t; meld("Naam bewaard"); } });
    const bestand = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: e => { const f = e.target.files[0]; e.target.value = ""; if (f) importeer(f); } });
    const d = venster("Instellingen", h("div", { class: "inhoud" },
      kanInstalleren() && [h("h3", {}, "App"), h("div", { class: "knoppen" }, installKnop())],
      h("h3", {}, "Jullie"), h("div", { class: "twee" }, veld("Blauw", nm("a")), veld("Geel", nm("b"))),
      keuze("Dit toestel is van", "me", [["a", n.a, "a"], ["b", n.b, "b"]], S.me, e => { S.me = e.target.value; bewaar(); teken(); }),
      h("h3", {}, "Delen"),
      S.link ? [h("p", { class: "uitleg" }, { ok: "Gekoppeld. Alles is gelijk.", verbinden: "Bezig met gelijkzetten.", offline: "Geen verbinding. Wijzigingen blijven op dit toestel en worden later verstuurd.", fout: "De database weigert toegang. Controleer de regels in Firebase." }[st[0]]),
        h("div", { class: "knoppen" }, h("button", { class: "knop", onclick: () => { d.close(); deelCode(); } }, "Koppelcode delen"), h("button", { class: "knop rood", onclick: async () => {
          if (!(await vraag("Dit toestel ontkoppelen?", "De agenda blijft op dit toestel staan, maar wijzigingen worden niet meer gedeeld.", [["ja", "Ontkoppelen", "rood"]]))) return;
          sync.stop(); sync = null; S.link = null; S.cursor = 0; S.tip = true; bewaar(); d.close(); teken(); } }, "Ontkoppelen"))]
        : [h("p", { class: "uitleg" }, "Dit toestel is niet gekoppeld. Alles blijft alleen hier."), h("div", { class: "knoppen" }, h("button", { class: "knop hoofd", onclick: () => { d.close(); koppelen(); } }, "Gsm's koppelen"), h("button", { class: "knop", onclick: () => { d.close(); codeInvoeren(); } }, "Ik heb een koppelcode"))],
      h("h3", {}, "Back-up"), h("p", { class: "uitleg" }, "Een back-up is een leesbaar bestand met al jullie items."), h("div", { class: "knoppen" }, h("button", { class: "knop", onclick: exporteer }, "Back-up maken"), h("button", { class: "knop", onclick: () => bestand.click() }, "Terugzetten"), bestand),
      h("h3", {}, "Goed om te weten"), h("p", { class: "uitleg" }, "Tweespan stuurt geen meldingen. Gedeelde items worden op je gsm versleuteld voor ze naar jullie database gaan.")));
  }

  /* ---------- starten ---------- */
  laad();
  const hash = location.hash.includes("TS1.") ? location.hash : "";
  if (hash) history.replaceState(null, "", location.pathname + location.search);
  teken();
  if (!S.me && !S.link) welkom();
  if (hash && !(S.link && K.naarCode(S.link) === K.naarCode(K.vanCode(hash) || { u: "", s: "" }))) codeInvoeren(appAdres() + hash);
  startSync();

  const wakker = () => { if (document.visibilityState !== "visible") return; if (vandaag() !== ui.nu) { const was = ui.nu; if (ui.dag === was) { ui.dag = vandaag(); ui.maand = ui.dag.slice(0, 7); } teken(); } };
  setInterval(wakker, 30000);
  document.addEventListener("visibilitychange", () => { wakker(); if (document.visibilityState === "visible" && sync) sync.wek(); });
  addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  addEventListener("online", () => sync && sync.wek());
  addEventListener("offline", () => sync && sync.zetStand("offline"));
  /* tweede tabblad op hetzelfde toestel: neem over wat daar veranderde */
  addEventListener("storage", e => {
    if (e.key !== SLEUTEL || !e.newValue) return;
    let d; try { d = JSON.parse(e.newValue); } catch (x) { return; }
    if (JSON.stringify(d.link) !== JSON.stringify(S.link) || d.me !== S.me) return location.reload();
    let n = 0;
    for (const r of Object.values(d.store.recs)) if (store.voeg(r) === "nieuw") { n++; if (d.store.dirty[r.id]) store.dirty[r.id] = 1; }
    if (n) teken();
  });

  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    let vernieuwd = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (vernieuwd) location.reload(); });
    const aanbod = w => meld("Er is een nieuwe versie.", "Vernieuwen", () => { vernieuwd = true; w.postMessage("vernieuw"); });
    navigator.serviceWorker.register("sw.js").then(reg => {
      if (reg.waiting && navigator.serviceWorker.controller) aanbod(reg.waiting);
      reg.addEventListener("updatefound", () => { const w = reg.installing; w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) aanbod(w); }); });
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
    }).catch(() => {});
  }
})();
