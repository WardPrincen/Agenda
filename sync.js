/* Tweespan – synchronisatie via een eigen Firebase Realtime Database.
   Alles wordt op het toestel versleuteld (AES-GCM). De sleutel zit alleen in de koppelcode, nooit in de database. */
(function (root) {
  "use strict";
  const enc = new TextEncoder(), dec = new TextDecoder();

  /* Deze regels plak je in Firebase. Zonder de onraadbare plaatsnaam kan niemand iets opvragen,
     en een oudere versie kan nooit over een nieuwere geschreven worden. */
  const REGELS = `{
  "rules": {
    "huis": {
      "$huis": {
        ".read": "$huis.length == 43",
        "r": {
          ".indexOn": ["s"],
          "$sleutel": {
            ".write": "$huis.length == 43 && newData.exists() && (!data.exists() || newData.child('t').val() >= data.child('t').val())",
            ".validate": "$sleutel.length <= 43 && newData.hasChildren(['d', 't', 's'])",
            "d": { ".validate": "newData.isString() && newData.val().length < 12000" },
            "t": { ".validate": "newData.isNumber()" },
            "s": { ".validate": "newData.val() == now" },
            "$anders": { ".validate": false }
          }
        }
      }
    }
  }
}`;

  function b64(bytes) {
    let s = ""; const u = new Uint8Array(bytes);
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));

  /* ---------- koppelcode ---------- */
  function schoonUrl(t) {
    let u; try { u = new URL(String(t).trim()); } catch (e) { return null; }
    const lok = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (lok) return u.protocol === "http:" ? u.origin + "/" + (u.searchParams.get("ns") ? "?ns=" + encodeURIComponent(u.searchParams.get("ns")) : "") : null;
    if (u.protocol !== "https:" || u.port || u.username || !/^[a-z0-9-]+(\.firebaseio\.com|\.[a-z0-9-]+\.firebasedatabase\.app)$/.test(u.hostname)) return null;
    return u.origin + "/";
  }
  const maakLink = u => ({ u, s: b64(root.crypto.getRandomValues(new Uint8Array(32))) });
  const naarCode = l => "TS1." + b64(enc.encode(JSON.stringify([l.u, l.s])));
  /* vindt de code ook in een volledige link of een doorgestuurd bericht */
  function vanCode(tekst) {
    const m = /TS1\.([A-Za-z0-9_-]{40,600})/.exec(String(tekst)); if (!m) return null;
    try {
      const [u, s] = JSON.parse(dec.decode(unb64(m[1]))), url = schoonUrl(u);
      return url && /^[A-Za-z0-9_-]{43}$/.test(s) ? { u: url, s } : null;
    } catch (e) { return null; }
  }

  /* ---------- sleutels en versleuteling ---------- */
  async function sleutels(link) {
    const basis = await crypto.subtle.importKey("raw", unb64(link.s), "HKDF", false, ["deriveBits"]);
    const leid = info => crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: enc.encode("tweespan-1"), info: enc.encode(info) }, basis, 256);
    const [huis, aes, mac] = await Promise.all([leid("huis"), leid("inhoud"), leid("naam")]);
    return { huis: b64(huis), aes: await crypto.subtle.importKey("raw", aes, "AES-GCM", false, ["encrypt", "decrypt"]),
      mac: await crypto.subtle.importKey("raw", mac, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]) };
  }
  const naamVan = async (K, id) => b64(await crypto.subtle.sign("HMAC", K.mac, enc.encode(id)));
  async function versleutel(K, rec) {
    const naam = await naamVan(K, rec.id), iv = crypto.getRandomValues(new Uint8Array(12));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(naam) }, K.aes, enc.encode(JSON.stringify(rec))));
    const alles = new Uint8Array(12 + c.length); alles.set(iv); alles.set(c, 12);
    return { naam, d: b64(alles) };
  }
  async function ontsleutel(K, naam, d) {
    try {
      const b = unb64(d);
      return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12), additionalData: enc.encode(naam) }, K.aes, b.subarray(12))));
    } catch (e) { return null; }
  }

  const adres = (link, pad, vraag) => {
    const u = new URL(link.u); u.pathname = "/" + pad + ".json";
    for (const k in vraag || {}) u.searchParams.set(k, vraag[k]);
    return u.href;
  };
  async function haal(url, opties) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
    try { return await fetch(url, Object.assign({ signal: c.signal, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" }, opties)); }
    finally { clearTimeout(t); }
  }
  const fout = (code, tekst) => Object.assign(new Error(tekst), { code });

  /* controleert de database vóór het koppelen; gooit een fout met een uitleg voor de gebruiker */
  async function controleer(link) {
    if (!root.crypto || !crypto.subtle) throw fout("https", "Koppelen werkt alleen als de app op een https-adres staat.");
    const K = await sleutels(link), pad = `huis/${K.huis}/r`;
    let r, open;
    try { open = await haal(adres(link, "", { shallow: "true" })); r = await haal(adres(link, pad, { orderBy: '"s"', limitToLast: 1 })); }
    catch (e) { throw fout("net", "De database is niet bereikbaar. Controleer je internet en het adres."); }
    if (r.status === 404) throw fout("adres", "Op dit adres staat geen database. Kopieer het adres opnieuw uit Firebase.");
    if (open.ok) throw fout("open", "Deze database staat open voor iedereen. Plak eerst de regels in Firebase en klik daar op Publish.");
    if (!r.ok) throw fout("regels", "De database weigert toegang. Plak de regels in Firebase en klik daar op Publish.");
    const w = await haal(adres(link, pad + "/proef", { print: "silent" }), { method: "PUT", body: JSON.stringify({ d: "proef", t: 0, s: { ".sv": "timestamp" } }) });
    if (!w.ok) throw fout("regels", "De database laat geen wijzigingen toe. Plak de regels opnieuw in Firebase en klik daar op Publish.");
  }

  /* ---------- de verbinding ---------- */
  class Sync {
    /* opt: link, store, cursor, bijWijziging(), bijStand(stand), bewaar(cursor) */
    constructor(opt) { Object.assign(this, opt); this.cursor = opt.cursor || 0; this.rij = Promise.resolve(); this.stand = "verbinden"; this.wacht = 2000; }
    zetStand(s) { if (!this.gestopt && s !== this.stand) { this.stand = s; this.bijStand(s); } }
    async start() {
      this.K = await sleutels(this.link); if (this.gestopt) return;
      this.pad = `huis/${this.K.huis}/r`; this.luister(); this.stuur();
      this.hart = setInterval(() => { if (Date.now() - this.teken > 80000) this.luister(); }, 20000);
    }
    stop() { this.gestopt = true; clearInterval(this.hart); clearTimeout(this.herT); clearTimeout(this.luisT); if (this.es) this.es.close(); }
    /* bij terugkeren naar de app of opnieuw internet */
    wek() { if (this.K && !this.gestopt) { this.wacht = 2000; this.luister(); this.stuur(); } }

    luister() {
      if (this.gestopt) return;
      if (this.es) this.es.close();
      clearTimeout(this.luisT); this.teken = Date.now();
      const es = this.es = new EventSource(adres(this.link, this.pad, { orderBy: '"s"', startAt: Math.max(0, this.cursor - 60000) }));
      const leef = () => { this.teken = Date.now(); };
      es.addEventListener("keep-alive", leef);
      const data = e => { leef(); this.rij = this.rij.then(() => this.ontvang(JSON.parse(e.data))).catch(() => {}); };
      es.addEventListener("put", data); es.addEventListener("patch", data);
      const weg = () => { es.close(); this.zetStand("fout"); this.later(); };
      es.addEventListener("cancel", weg); es.addEventListener("auth_revoked", weg);
      es.onerror = () => {
        if (this.es !== es) return;
        if (es.readyState !== 2) return this.zetStand("offline");
        // definitief gesloten: is er geen net, of weigert de database?
        haal(adres(this.link, this.pad, { orderBy: '"s"', limitToLast: 1 })).then(r => r.status === 401 || r.status === 403, () => false)
          .then(dicht => { if (this.es === es) { this.zetStand(dicht ? "fout" : "offline"); this.later(); } });
      };
    }
    later() { clearTimeout(this.luisT); this.luisT = setTimeout(() => this.luister(), this.wacht); this.wacht = Math.min(60000, this.wacht * 2); }

    async ontvang(m) {
      if (!m || this.gestopt) return;
      const deel = m.path === "/" ? m.data || {} : /^\/[^/]+$/.test(m.path) && m.data ? { [m.path.slice(1)]: m.data } : null;
      if (!deel) return this.luister(); // onverwachte deelwijziging: alles sinds de cursor opnieuw vragen
      const rijen = Object.entries(deel).filter(([, r]) => r && typeof r.d === "string");
      const recs = await Promise.all(rijen.map(([naam, r]) => ontsleutel(this.K, naam, r.d)));
      if (this.gestopt) return;
      let nieuw = 0, terug = 0, cur = this.cursor;
      rijen.forEach(([, r], i) => {
        if (Number.isFinite(r.s)) cur = Math.max(cur, r.s);
        const u = recs[i] ? this.store.voeg(recs[i]) : "fout";
        if (u === "nieuw") nieuw++;
        if (u === "ouder") { this.store.dirty[recs[i].id] = 1; terug++; } // het onze is nieuwer: (opnieuw) versturen
      });
      const verder = cur !== this.cursor; this.cursor = cur; this.wacht = 2000;
      if (nieuw || terug || verder) this.bewaar(cur);
      if (nieuw) this.bijWijziging();
      this.zetStand("ok");
      if (terug) this.stuur();
    }

    /* verstuurt alle wijzigingen die nog niet in de database staan */
    async stuur() {
      if (!this.K || this.gestopt) return;
      if (this.bezig) { this.nogEens = true; return; }
      this.bezig = true; this.nogEens = false; clearTimeout(this.herT);
      let mis = null;
      const ids = Object.keys(this.store.dirty);
      const werker = async () => {
        while (ids.length && !mis && !this.gestopt) {
          const id = ids.pop(), rec = this.store.recs[id];
          if (!rec) { delete this.store.dirty[id]; continue; }
          try { await this.stuurEen(id, rec); } catch (e) { mis = e; }
        }
      };
      await Promise.all([werker(), werker(), werker(), werker()]);
      this.bezig = false; if (this.gestopt) return;
      this.bewaar(this.cursor);
      if (mis) {
        this.zetStand(mis.code === "regels" ? "fout" : "offline");
        this.herT = setTimeout(() => this.stuur(), this.wacht); this.wacht = Math.min(60000, this.wacht * 2);
      } else if (this.nogEens) this.stuur();
      else this.bijStand(this.stand);
    }
    async stuurEen(id, rec) {
      const { naam, d } = await versleutel(this.K, rec), pad = this.pad + "/" + naam;
      const klaar = () => { if (this.store.recs[id] === rec) delete this.store.dirty[id]; };
      const r = await haal(adres(this.link, pad, { print: "silent" }), { method: "PUT", body: JSON.stringify({ d, t: rec.t, s: { ".sv": "timestamp" } }) });
      if (r.ok) return klaar();
      if (r.status !== 401 && r.status !== 403) throw fout("net", "HTTP " + r.status);
      // geweigerd: waarschijnlijk staat er al iets nieuwers; haal dat op
      const g = await haal(adres(this.link, pad)); if (!g.ok) throw fout("regels", "geen toegang");
      const rij = await g.json(), ander = rij && (await ontsleutel(this.K, naam, rij.d));
      const u = ander ? this.store.voeg(ander) : "fout";
      if (u === "nieuw") return this.bijWijziging();
      if (u === "gelijk") return klaar();
      if (!ander || rij.t <= rec.t) throw fout("regels", "geen toegang");
    }
  }

  root.Koppel = { REGELS, schoonUrl, maakLink, naarCode, vanCode, sleutels, versleutel, ontsleutel, naamVan, controleer, adres, Sync };
})(globalThis);
