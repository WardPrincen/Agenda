/* Tweespan – rekenkern: datums, herhaling, records en samenvoegen. Geen scherm, geen netwerk. */
(function (root) {
  "use strict";

  /* ---------- datums (altijd als tekst JJJJ-MM-DD) ---------- */
  const DAG = 86400000;
  const p2 = n => String(n).padStart(2, "0");
  const utc = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const vanUtc = ms => new Date(ms).toISOString().slice(0, 10);
  const isDatum = s => typeof s === "string" && /^[12]\d{3}-\d\d-\d\d$/.test(s) && !isNaN(utc(s)) && vanUtc(utc(s)) === s;
  const isUur = s => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const plusDagen = (iso, n) => vanUtc(utc(iso) + n * DAG);
  const verschil = (a, b) => Math.round((utc(b) - utc(a)) / DAG);
  const weekdag = iso => (new Date(utc(iso)).getUTCDay() + 6) % 7; // 0 = maandag
  const lokaal = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  function plusMaanden(iso, n) {
    const m = +iso.slice(0, 4) * 12 + (+iso.slice(5, 7) - 1) + n;
    const j = Math.floor(m / 12), mm = m - j * 12;
    const laatste = new Date(Date.UTC(j, mm + 1, 0)).getUTCDate();
    return `${j}-${p2(mm + 1)}-${p2(Math.min(+iso.slice(8, 10), laatste))}`;
  }

  /* ---------- herhaling ---------- */
  const keer = (it, i) => {
    const r = it.rec;
    if (!r) return it.date;
    if (r.f === "d") return plusDagen(it.date, i * r.n);
    if (r.f === "w") return plusDagen(it.date, i * r.n * 7);
    return plusMaanden(it.date, i * r.n * (r.f === "y" ? 12 : 1));
  };
  /* kleinste volgnummer waarvan de datum op of na d valt */
  function vanafIndex(it, d) {
    if (!it.rec || d <= it.date) return 0;
    const stap = { d: 1, w: 7, m: 31, y: 366 }[it.rec.f] * it.rec.n;
    let i = Math.max(0, Math.floor(verschil(it.date, d) / stap) - 1);
    while (keer(it, i) < d) i++;
    return i;
  }
  const indexVan = (it, d) => { const i = vanafIndex(it, d); return keer(it, i) === d ? i : -1; };
  const voorbij = (it, d) => !!(it.rec && it.rec.until && d > it.rec.until);
  const duur = it => (it.allDay && it.end && it.end > it.date ? verschil(it.date, it.end) : 0);

  const sleutel = (soort, id, datum) => `${soort}_${id}_${datum || "los"}`;
  /* Een eenmalige taak heeft één vinkje, los van de datum: verplaatst de partner ze intussen, dan blijft ze afgevinkt. */
  const vinkId = (it, d) => sleutel("done", it.id, it.rec ? d : "");
  const ander = w => (w === "a" ? "b" : "a");
  const wie = (it, i) => (it.who === "turn" ? (i % 2 ? ander(it.first) : it.first) : it.who);

  /* ---------- opslag van records ---------- */
  const SOORTEN = ["ev", "task", "done", "skip", "cfg"];
  const tekst = (s, max) => (typeof s === "string" ? s.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max) : "");
  const isId = s => typeof s === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(s);

  /* maakt van onbekende invoer een geldige waarde, of undefined als het niets bruikbaars is */
  function schoon(k, v) {
    if (v === null) return null;
    if (!v || typeof v !== "object") return undefined;
    if (k === "cfg") return { a: tekst(v.a, 20) || "Persoon 1", b: tekst(v.b, 20) || "Persoon 2" };
    if (k === "skip") return isId(v.id) && isDatum(v.date) ? { id: v.id, date: v.date } : undefined;
    if (k === "done") {
      if (!isId(v.id) || !(v.date === "" || isDatum(v.date)) || !Number.isFinite(v.at)) return undefined;
      return { id: v.id, date: v.date, by: ["a", "b", "ab"].includes(v.by) ? v.by : "ab", at: v.at, title: tekst(v.title, 120) };
    }
    if (k !== "ev" && k !== "task") return undefined;
    const o = { title: tekst(v.title, 120), note: tekst(v.note, 1000), date: isDatum(v.date) ? v.date : "" };
    if (!o.title || (k === "ev" && !o.date)) return undefined;
    const r = v.rec;
    o.rec = r && o.date && ["d", "w", "m", "y"].includes(r.f)
      ? { f: r.f, n: Math.min(99, Math.max(1, Math.round(+r.n) || 1)), until: isDatum(r.until) ? r.until : "" } : null;
    if (k === "task") {
      o.who = ["a", "b", "ab", "turn"].includes(v.who) ? v.who : "ab";
      if (o.who === "turn" && !o.rec) o.who = "ab";
      o.first = v.first === "b" ? "b" : "a";
    } else {
      o.who = ["a", "b", "ab"].includes(v.who) ? v.who : "ab";
      o.place = tekst(v.place, 120);
      o.allDay = !!v.allDay || !isUur(v.from);
      o.from = o.allDay ? "" : v.from;
      o.to = !o.allDay && isUur(v.to) ? v.to : "";
      o.end = o.allDay && isDatum(v.end) && v.end > o.date && verschil(o.date, v.end) <= 366 ? v.end : "";
    }
    return o;
  }
  function schoonRecord(r) {
    if (!r || typeof r !== "object" || !isId(r.by) || !SOORTEN.includes(r.k) || !Number.isFinite(r.t) || r.t < 0) return null;
    if (typeof r.id !== "string" || !/^[A-Za-z0-9_-]{1,90}$/.test(r.id)) return null;
    const v = schoon(r.k, r.v);
    return v === undefined ? null : { id: r.id, k: r.k, v, t: Math.floor(r.t), by: r.by };
  }
  /* > 0 als x wint van y; op elk toestel dezelfde uitkomst */
  const vergelijk = (x, y) => x.t - y.t || (x.by < y.by ? -1 : x.by > y.by ? 1 : 0);

  const rnd = n => Array.from(root.crypto.getRandomValues(new Uint8Array(n)), b => (b % 36).toString(36)).join("");

  class Store {
    constructor(data) {
      this.recs = Object.create(null); this.dirty = Object.create(null);
      this.by = data && isId(data.by) ? data.by : rnd(10);
      for (const r of Object.values((data && data.recs) || {})) { const s = schoonRecord(r); if (s) this.recs[s.id] = s; }
      for (const id of Object.keys((data && data.dirty) || {})) if (this.recs[id]) this.dirty[id] = 1;
      this.max = Object.values(this.recs).reduce((m, r) => Math.max(m, r.t), 0);
    }
    toJSON() { return { by: this.by, recs: this.recs, dirty: this.dirty }; }
    nieuwId() { return rnd(14); }
    zet(id, k, v) {
      const s = schoon(k, v);
      if (s === undefined) throw new Error("ongeldige inhoud");
      this.max = Math.max(Date.now(), this.max + 1);
      this.dirty[id] = 1;
      return (this.recs[id] = { id, k, v: s, t: this.max, by: this.by });
    }
    wis(id) { const r = this.recs[id]; if (r && r.v) this.zet(id, r.k, null); }
    /* record van elders: "nieuw" (overgenomen), "gelijk", "ouder" (het onze wint) of "fout" */
    voeg(rec) {
      const r = schoonRecord(rec); if (!r) return "fout";
      this.max = Math.max(this.max, r.t);
      const h = this.recs[r.id], c = h ? vergelijk(r, h) : 1;
      if (c > 0) { this.recs[r.id] = r; delete this.dirty[r.id]; return "nieuw"; }
      return c === 0 ? "gelijk" : "ouder";
    }
    get(id, k) { const r = this.recs[id]; return r && r.v && (!k || r.k === k) ? r.v : null; }
    lijst(k) { const uit = []; for (const id in this.recs) { const r = this.recs[id]; if (r.k === k && r.v) uit.push(Object.assign({ id, rid: id }, r.v)); } return uit; } // bij done/skip is id de taak
    namen() { return this.get("cfg", "cfg") || { a: "Persoon 1", b: "Persoon 2" }; }
    isWeg(id, d) { return !!this.get(sleutel("skip", id, d), "skip"); }
    gedaan(it, d) { const rid = vinkId(it, d), v = this.get(rid, "done"); return v && Object.assign({ rid }, v); }

    /* oude vinkjes van herhalende taken opruimen (alleen op dit toestel), zodat de opslag klein blijft */
    ruimOp(vandaag) {
      const grens = plusDagen(vandaag, -400);
      for (const d of this.lijst("done")) {
        if (!d.date || d.date >= grens || this.dirty[d.rid]) continue;
        const t = this.get(d.id, "task");
        if (!t || !t.rec) continue;
        // de laatste geldige keer blijft altijd staan, anders lijkt een afgelopen reeks plots te laat
        let i = vanafIndex(t, plusDagen(vandaag, 1)) - 1;
        while (i > 0 && (voorbij(t, keer(t, i)) || this.isWeg(d.id, keer(t, i)))) i--;
        if (i > 0 && d.date < keer(t, i)) delete this.recs[d.rid];
      }
    }
  }

  /* ---------- vragen aan de agenda ---------- */
  /* alle keren van een item die (deels) tussen van en tot vallen */
  function keren(store, it, van, tot) {
    if (!it.date) return [];
    const n = duur(it), uit = [];
    for (let i = vanafIndex(it, plusDagen(van, -n)); ; i++) {
      const d = keer(it, i);
      if (d > tot || voorbij(it, d)) break;
      if (plusDagen(d, n) >= van && !store.isWeg(it.id, d)) uit.push({ it, i, date: d, eind: plusDagen(d, n), who: wie(it, i) });
      if (!it.rec) break;
    }
    return uit;
  }
  const abc = new Intl.Collator("nl").compare;
  const begin = o => o.it.from || ""; // taken en hele dagen hebben geen uur
  const opUur = (x, y) => (begin(x) < begin(y) ? -1 : begin(x) > begin(y) ? 1 : abc(x.it.title, y.it.title)) || (x.it.id < y.it.id ? -1 : 1);

  /* { datum: {ev:[], task:[]} } voor een periode */
  function periode(store, van, tot) {
    const dagen = {};
    for (let d = van; d <= tot; d = plusDagen(d, 1)) dagen[d] = { ev: [], task: [] };
    for (const it of store.lijst("ev")) for (const o of keren(store, it, van, tot))
      for (let d = o.date < van ? van : o.date; d <= o.eind && d <= tot; d = plusDagen(d, 1)) dagen[d].ev.push(o);
    for (const it of store.lijst("task")) for (const o of keren(store, it, van, tot)) {
      o.done = store.gedaan(it, o.date); dagen[o.date].task.push(o);
    }
    for (const d in dagen) { dagen[d].ev.sort(opUur); dagen[d].task.sort((x, y) => !!x.done - !!y.done || opUur(x, y)); }
    return dagen;
  }

  /* de ene keer van een taak die nu telt: de laatste gemiste of die van vandaag, anders de volgende open keer */
  function openKeer(store, it, vandaag) {
    if (!it.rec) return store.gedaan(it, it.date) ? null : { it, i: 0, date: it.date, who: wie(it, 0) };
    let i = vanafIndex(it, plusDagen(vandaag, 1)) - 1;
    // een geschrapte keer sluit af wat ervoor kwam: oudere gemiste keren duiken niet opnieuw op
    for (; i >= 0; i--) { if (store.isWeg(it.id, keer(it, i))) i = -1; else if (!voorbij(it, keer(it, i))) break; }
    if (i >= 0 && !store.gedaan(it, keer(it, i))) return { it, i, date: keer(it, i), who: wie(it, i) };
    for (i = vanafIndex(it, plusDagen(vandaag, 1)); ; i++) {
      const d = keer(it, i);
      if (voorbij(it, d)) return null;
      if (!store.isWeg(it.id, d) && !store.gedaan(it, d)) return { it, i, date: d, who: wie(it, i) };
    }
  }
  /* taken in groepen voor het scherm Taken */
  function takenlijst(store, vandaag) {
    const g = { laat: [], vandaag: [], week: [], later: [], los: [], klaar: [] }, week = plusDagen(vandaag, 7);
    for (const it of store.lijst("task")) {
      const o = openKeer(store, it, vandaag);
      if (o) g[!o.date ? "los" : o.date < vandaag ? "laat" : o.date === vandaag ? "vandaag" : o.date <= week ? "week" : "later"].push(o);
    }
    for (const d of store.lijst("done")) {
      const it = store.get(d.id, "task"); if (lokaal(new Date(d.at)) < plusDagen(vandaag, -6)) continue;
      if (!it) { // de taak is gewist, maar wie ze deed telt nog mee
        if (d.title) g.klaar.push({ it: { id: d.id, title: d.title, note: "", rec: null }, weg: true, i: 0, date: d.date, who: d.by, done: d });
        continue;
      }
      const item = Object.assign({ id: d.id }, it), i = it.rec && d.date ? Math.max(0, indexVan(item, d.date)) : 0;
      g.klaar.push({ it: item, i, date: it.rec ? d.date : it.date, who: wie(item, i), done: d });
    }
    for (const k in g) g[k].sort((x, y) => x.date.localeCompare(y.date) || opUur(x, y));
    g.klaar.sort((x, y) => y.done.at - x.done.at);
    return g;
  }
  /* aantal afgevinkte taken per persoon; samen gedaan telt voor allebei */
  const verdeling = klaar => klaar.reduce((s, o) => { if (o.done.by !== "b") s.a++; if (o.done.by !== "a") s.b++; return s; }, { a: 0, b: 0 });

  /* een hele reeks (of los item) bewaren; verschuift de start, dan schuiven vinkjes en geschrapte keren mee */
  function bewaarReeks(store, id, k, nieuw) {
    const oud = store.get(id, k);
    store.zet(id, k, nieuw);
    const nu = store.get(id, k);
    if (!oud) return;
    const was = Object.assign({ id }, oud), wordt = Object.assign({ id }, nu), ritme = x => (x.rec ? x.rec.f + x.rec.n : "");
    if (ritme(oud) === ritme(nu) && (oud.date === nu.date || !nu.rec)) return;
    const weg = [], zet = [];
    for (const s of ["done", "skip"]) for (const d of store.lijst(s)) if (d.id === id) {
      const i = was.rec ? indexVan(was, d.date) : 0;
      if (ritme(oud) !== ritme(nu) && i !== 0) { if (!nu.rec) weg.push(d.rid); continue; }
      if (i < 0 || (s === "skip" && !nu.rec)) continue;
      const datum = keer(wordt, i), rid = s === "done" ? vinkId(wordt, datum) : sleutel(s, id, datum);
      if (rid !== d.rid) { weg.push(d.rid); zet.push([rid, s, Object.assign({}, d, { date: datum })]); }
    }
    const doel = new Set(zet.map(z => z[0]));
    for (const rid of weg) if (!doel.has(rid)) store.wis(rid);
    for (const z of zet) store.zet(...z);
  }
  /* "deze en alle volgende keren": de oude reeks stopt vóór keer o, een nieuwe begint op nieuw.date */
  function splitsReeks(store, id, k, o, nieuw, nieuwId) {
    const oud = Object.assign({ id }, store.get(id, k) || o.it);
    stopReeks(store, id, k, o);
    const v = Object.assign({}, nieuw);
    if (v.who === "turn") v.first = wie({ who: "turn", first: v.first }, o.i); // de beurt loopt gewoon door
    store.zet(nieuwId, k, v);
    const nu = Object.assign({ id: nieuwId }, store.get(nieuwId, k)), zelfde = nu.rec && nu.rec.f === oud.rec.f && nu.rec.n === oud.rec.n;
    for (const s of ["done", "skip"]) for (const d of store.lijst(s)) if (d.id === id && d.date >= o.date) {
      const i = indexVan(oud, d.date) - o.i;
      if (i < 0 || (i > 0 && !zelfde) || (s === "skip" && (i === 0 || !nu.rec))) continue;
      const datum = keer(nu, i);
      store.zet(s === "done" ? vinkId(nu, datum) : sleutel(s, nieuwId, datum), s, Object.assign({}, d, { id: nieuwId, date: datum }));
      if (s === "done") store.wis(d.rid);
    }
  }
  function stopReeks(store, id, k, o) {
    const it = store.get(id, k) || o.it;
    store.zet(id, k, Object.assign({}, it, { rec: Object.assign({}, it.rec, { until: plusDagen(o.date, -1) }) }));
    store.zet(sleutel("skip", id, o.date), "skip", { id, date: o.date });
  }
  /* back-up terugzetten: items, geschrapte keren en (bij gewijzigde items) vinkjes krijgen weer de stand van de back-up */
  function zetTerug(store, recs) {
    const erin = new Set(recs.filter(r => r.v).map(r => r.id)), items = new Set(), anders = new Set();
    const gelijk = r => { const h = store.recs[r.id]; return h && JSON.stringify(h.v) === JSON.stringify(r.v); };
    for (const r of recs) if (r.v && (r.k === "ev" || r.k === "task")) { items.add(r.id); if (!gelijk(r)) anders.add(r.id); }
    for (const d of store.lijst("skip")) if (items.has(d.id) && !erin.has(d.rid)) store.wis(d.rid);
    for (const d of store.lijst("done")) if (anders.has(d.id) && !erin.has(d.rid)) store.wis(d.rid);
    for (const r of recs) if (r.v && !gelijk(r)) store.zet(r.id, r.k, r.v);
  }

  /* ---------- Belgische feestdagen ---------- */
  const feestCache = {};
  function feestdagen(j) {
    if (feestCache[j]) return feestCache[j];
    const a = j % 19, b = Math.floor(j / 100), c = j % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25),
      g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
      l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
      mnd = Math.floor((h + l - 7 * m + 114) / 31), dag = ((h + l - 7 * m + 114) % 31) + 1;
    const pasen = `${j}-${p2(mnd)}-${p2(dag)}`;
    return (feestCache[j] = {
      [`${j}-01-01`]: "Nieuwjaar", [`${j}-05-01`]: "Dag van de Arbeid", [`${j}-07-21`]: "Nationale feestdag",
      [`${j}-08-15`]: "O.L.V.-Hemelvaart", [`${j}-11-01`]: "Allerheiligen", [`${j}-11-11`]: "Wapenstilstand", [`${j}-12-25`]: "Kerstmis",
      [pasen]: "Pasen", [plusDagen(pasen, 1)]: "Paasmaandag", [plusDagen(pasen, 39)]: "O.L.H.-Hemelvaart",
      [plusDagen(pasen, 49)]: "Pinksteren", [plusDagen(pasen, 50)]: "Pinkstermaandag",
    });
  }
  const feestdag = iso => feestdagen(+iso.slice(0, 4))[iso] || "";

  const Core = { isDatum, isUur, plusDagen, plusMaanden, verschil, weekdag, lokaal, keer, vanafIndex, indexVan, duur, sleutel, ander, wie,
    schoon, schoonRecord, vergelijk, Store, keren, periode, openKeer, takenlijst, verdeling, vinkId, bewaarReeks, splitsReeks, stopReeks, zetTerug, feestdag };
  if (typeof module !== "undefined" && module.exports) module.exports = Core; else root.Core = Core;
})(typeof globalThis !== "undefined" ? globalThis : self);
