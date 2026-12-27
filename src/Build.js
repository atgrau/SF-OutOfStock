// Generates output\OutOfStock.esm and output\Strings from Starfield.esm, config.json and loc.
const fs = require('fs'), path = require('path');
const P = require('./Plugin.js');
const { get, edid, sub } = P;

const NAME = 'OutOfStock';
const game = process.argv[2] || 'C:/Program Files (x86)/Steam/steamapps/common/Starfield';
const data = path.join(game, 'Data'), out = path.join(__dirname, '..', 'output');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));

const TIERS = ['common', 'uncommon', 'rare', 'exotic', 'unique'];
for (const t of [...TIERS, 'mixed']) if (!(cfg.chanceNone[t] >= 0 && cfg.chanceNone[t] <= 100)) throw new Error(`chanceNone.${t} must be 0-100`);
for (const n of [cfg.quantityMult, cfg.priceMult]) if (!(n > 0)) throw new Error('multipliers must be above 0');
if (!Number.isInteger(cfg.restockDays) || cfg.restockDays < 1) throw new Error('restockDays must be a whole number, 1 or more');

const base = P.readPlugin(path.join(data, 'Starfield.esm'), ['GMST', 'LVLI', 'MISC', 'CONT', 'GLOB', 'KYWD', 'IRES']);
const byId = new Map();
for (const list of Object.values(base.recs)) for (const r of list) byId.set(r.id, r);

const isResource = r => r?.type === 'MISC' && /^(Inorg|Org|Mfg_)/.test(edid(r)) && !/_DELETE/.test(edid(r));
const isVendorList = r => /vendor|tradeship/i.test(edid(r));
const entries = r => r.subs.filter(s => s.type === 'LVLO');
const ref = e => e.data.readUInt32LE(4);
const cap = t => t[0].toUpperCase() + t.slice(1);
const copy = r => ({ ...r, subs: r.subs.map(s => sub(s.type, Buffer.from(s.data))) });

// Everything an entry can end up giving: resources and other items.
const memo = new Map();
function contents(id) {
  if (memo.has(id)) return memo.get(id);
  const c = { res: new Set(), other: new Set() };
  memo.set(id, c);
  const r = byId.get(id);
  if (isResource(r)) c.res.add(id);
  else if (r?.type === 'LVLI') for (const e of entries(r)) {
    const k = contents(ref(e));
    k.res.forEach(x => c.res.add(x)); k.other.forEach(x => c.other.add(x));
  } else c.other.add(id);
  return c;
}

function tierOf(r) {
  const k = get(r, 'KWDA') || Buffer.alloc(0);
  for (let i = 0; i < k.length; i += 4) {
    const m = /^ResourceRarity0([0-4])|^ResourceTypeManufactured(Common|Uncommon|Rare|Exotic|Unique)$/.exec(edid(byId.get(k.readUInt32LE(i)) || { subs: [] }));
    if (m) return m[1] ? TIERS[+m[1]] : m[2].toLowerCase();
  }
  return 'unique';
}
function tierOfEntry(id) {
  const tiers = new Set([...contents(id).res].map(x => tierOf(byId.get(x))));
  return tiers.size === 1 ? [...tiers][0] : 'mixed';
}

// Own globals, set by the script, so the vanilla ones keep driving food ingredients.
const vanillaGlobals = new Map(TIERS.map(t => {
  const g = base.recs.GLOB.find(r => edid(r) === `LL_ChanceNone_Vendor_Crafting_${cap(t)}`);
  if (!g) throw new Error(`vanilla global for ${t} not found`);
  return [g.id, t];
}));
// Fixed ids: saves refer to them.
const ID = { quest: 0x800, option: 0x801, optionGroup: 0x802, vanillaAll: 0x805, vanilla: 0x810, scarce: 0x820, lists: 0x840 };
for (const k in ID) ID[k] += 0x01000000;
// Gates open in Scarce mode only, with their chance of nothing. New ones go last: ids are fixed.
const SCARCE = [...TIERS, 'mixed', 'local', 'far'];
const scarceChance = t => t === 'local' ? 0 : t === 'far' ? cfg.local.farChanceNone : cfg.chanceNone[t];
const scarceMode = cfg.defaultMode === 1, vanillaMode = cfg.defaultMode === 0;
const global = (id, name, value) => ({
  type: 'GLOB', flags: 0, id, version: base.recs.GLOB[0].version,
  subs: [sub('EDID', P.zstr(name)), sub('FLTV', P.f32(value))]
});
const vanillaIds = [...vanillaGlobals.keys()];
const globals = [
  global(ID.vanillaAll, 'OOS_Vanilla_All', vanillaMode ? 0 : 100),
  ...TIERS.map((t, i) => global(ID.vanilla + i, `OOS_Vanilla_${cap(t)}`, vanillaMode ? get(byId.get(vanillaIds[i]), 'FLTV').readFloatLE(0) : 100)),
  ...SCARCE.map((t, i) => global(ID.scarce + i, `OOS_Scarce_${cap(t)}`, scarceMode ? scarceChance(t) : 100))
];

// Sold as in the base game in every mode: it cannot be mined, farmed or crafted.
const NOT_LIMITED = ['LL_Resource_Org_Unique_QuarkDegenerateTissue', 'LL_Resource_Org_Unique_QuarkDegenerateTissue_75'];
let notLimited = 0;

// Every limited stock becomes two sublists: vanilla and scarce. The globals open one or none.
const lists = new Map(), newLists = [], skipped = [], visited = new Set();
let leaves = 0, leaks = 0;
const USE_ALL = 4;

function entry(level, id, count = 1, chanceNone = 0) {
  const d = Buffer.alloc(12);
  d.writeUInt16LE(level, 0); d.writeUInt32LE(id, 4); d.writeUInt16LE(count, 8); d[10] = chanceNone;
  return sub('LVLO', d);
}
function newList(name, model, list, gate) {
  const id = ID.lists + newLists.length;
  if (id > 0x01000fff) throw new Error('too many new records for a small master');
  newLists.push({
    type: 'LVLI', flags: 0, id, version: model.version,
    subs: [sub('EDID', P.zstr(`OOS_${name}`)), sub('OBND', Buffer.alloc(get(model, 'OBND').length)), sub('ODTY', P.f32(0)),
      sub('LVLD', P.f32(0)), sub('LVLM', Buffer.from([0])), sub('LVLF', Buffer.from([USE_ALL, 0])),
      ...(gate ? [sub('LVLG', P.u32(gate))] : []), sub('LLCT', Buffer.from([list.filter(s => s.type === 'LVLO').length])), ...list, sub('FLLD', P.u32(1))]
  });
  return id;
}
const scaled = e => {
  const d = Buffer.from(e.data);
  d.writeUInt16LE(Math.max(1, Math.round(d.readUInt16LE(8) * cfg.quantityMult)), 8);
  return sub('LVLO', d);
};
// Loot lists give their own amounts, often large: a list of one resource is replaced by that resource.
const TYPICAL = 12; // Units the vendor lists give of a common resource.
const small = e => {
  const res = [...contents(ref(e)).res];
  return res.length === 1 && byId.get(ref(e)).type === 'LVLI' ? entry(e.data.readUInt16LE(0), res[0], Math.max(1, Math.round(TYPICAL * cfg.quantityMult))) : scaled(e);
};
const pair = (name, model, list, vanillaGate, tier) => [
  newList(`${name}_V`, model, list, vanillaGate),
  newList(`${name}_S`, model, list.map(small), ID.scarce + SCARCE.indexOf(tier))
];

function visit(id) {
  if (visited.has(id)) return;
  visited.add(id);
  const r = byId.get(id);
  if (r?.type !== 'LVLI' || !contents(id).res.size) return;
  const tier = vanillaGlobals.get(get(r, 'LVLG')?.readUInt32LE(0)), name = edid(r);
  const list = [];
  if (tier) {
    if (contents(id).other.size) { skipped.push(`${name}: gated list with other items`); return; }
    if (r.subs.some(s => s.type === 'CTDA') || get(r, 'LVLF').readUInt16LE(0) !== USE_ALL) throw new Error(`${name}: unexpected layout`);
    list.push(...pair(name, r, entries(r), ID.vanilla + TIERS.indexOf(tier), tier).map(x => entry(1, x)));
    leaves++;
  } else {
    const useAll = get(r, 'LVLF').readUInt16LE(0) & USE_ALL;
    let changed = false;
    // An entry is an LVLO and the conditions after it.
    for (let i = 0; i < r.subs.length; i++) {
      const e = r.subs[i];
      if (e.type !== 'LVLO') continue;
      const extra = [];
      while (r.subs[i + 1]?.type.startsWith('CT') || r.subs[i + 1]?.type.startsWith('CI')) extra.push(r.subs[++i]);
      const target = byId.get(ref(e)), k = contents(ref(e));
      const nested = target?.type === 'LVLI' && isVendorList(target);
      if (k.res.size && nested) visit(target.id);
      // Loot lists are shared with the rest of the game: limit the entry, not the list.
      // One stray item in a resource list does not exempt it.
      const mostlyOther = k.other.size * 5 > k.res.size;
      if (k.res.size && !nested && mostlyOther) skipped.push(`${name} -> ${edid(target)}: ${k.res.size} resources, ${k.other.size} other items`);
      if (!k.res.size || nested || mostlyOther) { list.push(e, ...extra); continue; }
      const level = e.data.readUInt16LE(0), sublist = `${name}_${leaks}`;
      let ids = pair(sublist, r, [e], ID.vanillaAll, tierOfEntry(target.id));
      // Lists that pick one entry must keep the same number of entries.
      if (!useAll) ids = [newList(sublist, r, ids.map(x => entry(1, x)))];
      // Its two sublists stay, unused, so that the ids after them do not move.
      if (NOT_LIMITED.includes(edid(target))) { list.push(e, ...extra); leaks++; notLimited++; continue; }
      for (const x of ids) list.push(entry(level, x), ...extra);
      changed = true; leaks++;
    }
    if (!changed) return;
  }
  const count = list.filter(s => s.type === 'LVLO').length;
  if (count > 255) throw new Error(`${name}: too many entries`);
  const first = r.subs.findIndex(s => s.type === 'LVLO'), last = r.subs.findLastIndex(s => s.type === 'LVLO' || /^C[TI]/.test(s.type));
  const c = copy({ ...r, subs: [...r.subs.slice(0, first), ...list, ...r.subs.slice(last + 1)] });
  get(c, 'LLCT')[0] = count;
  if (tier) { get(c, 'LVLD').writeFloatLE(0); c.subs = c.subs.filter(s => s.type !== 'LVLG'); }
  lists.set(id, c);
}
for (const c of base.recs.CONT) if (/vendor/i.test(edid(c))) for (const s of c.subs) if (s.type === 'CNTO') {
  const id = s.data.readUInt32LE(0), r = byId.get(id);
  if (!contents(id).res.size) continue;
  if (r.type === 'LVLI' && isVendorList(r)) visit(id); else skipped.push(`container ${edid(c)} -> ${edid(r)}`);
}

// Stock lists no base game shop uses, but other plugins may.
for (const r of base.recs.LVLI) if (/^LLS?_Vendor_Crafting_/.test(edid(r))) visit(r.id);
// Vendor lists in no container: settlement scripts fill the shops they spawn with them.
// Not the TradeShip lists, which are ship cargo.
for (const r of base.recs.LVLI) if (/vendor/i.test(edid(r))) visit(r.id);
// Stock unlocked as a quest reward stays as in the base game.
const QUEST_LISTS = ['LL_Vendor_UC03_AqueousHematite'];
for (const name of QUEST_LISTS) {
  const r = base.recs.LVLI.find(x => edid(x) === name);
  if (!r || !lists.delete(r.id)) throw new Error(`${name}: quest list not found`);
}

if (notLimited !== NOT_LIMITED.length) throw new Error(`${NOT_LIMITED}: expected once each in vendor lists`);

// Local stock: in Scarce mode, shops on a planet sell the minerals, gases and liquids of that planet
// more often. The condition is the one the game uses for surface loot, asked about the player: many
// settlement vendors share one container, kept in a holding cell that is on no planet.
const ON_PLANET = 949, RUN_ON_REFERENCE = 2, PLAYER = 0x14;
const localResources = new Map();
for (const r of base.recs.LVLI) for (const x of r.subs) {
  if (x.type !== 'CTDA' || x.data.readUInt16LE(8) !== ON_PLANET) continue;
  const name = edid(byId.get(x.data.readUInt32LE(12))).replace(/^Res/, '').replace(/_[GL]$/, '');
  if (localResources.has(name)) continue;
  const item = base.recs.MISC.find(m => edid(m) === name);
  if (!isResource(item)) throw new Error(`${name}: resource item not found`);
  const c = Buffer.from(x.data);
  c.writeUInt32LE(RUN_ON_REFERENCE, 20); c.writeUInt32LE(PLAYER, 24);
  localResources.set(name, { item, condition: c });
}
if (!localResources.size) throw new Error('no planet resource conditions found');
for (const [kind, k] of Object.entries(cfg.local.shops)) {
  const model = base.recs.LVLI.find(r => edid(r) === k.lists[0]), stock = [];
  for (const [name, { item, condition }] of localResources) {
    const tier = tierOf(item), [min, extra] = k.quantity[tier];
    const amount = newList(`Local_${kind}_${name}`, model, [entry(1, item.id, min), entry(1, item.id, extra, 50)]);
    stock.push(entry(1, amount, 1, k.chanceNone[tier]), sub('CTDA', Buffer.from(condition)));
  }
  const id = newList(`Local_${kind}`, model, stock, ID.scarce + SCARCE.indexOf('local'));
  for (const name of k.lists) {
    const r = base.recs.LVLI.find(x => edid(x) === name);
    if (!r || get(r, 'LVLF').readUInt16LE(0) !== USE_ALL) throw new Error(`${name}: unexpected layout`);
    const c = lists.get(r.id) || copy(r);
    if (k.farLists) c.subs = c.subs.flatMap(e => {
      const target = e.type === 'LVLO' && edid(byId.get(ref(e)) || { subs: [] });
      if (!k.farLists.includes(target)) return [e];
      return [entry(1, newList(`Far_${name}_V`, r, [e], ID.vanillaAll)), entry(1, newList(`Far_${name}_S`, r, [e], ID.scarce + SCARCE.indexOf('far')))];
    });
    c.subs.splice(c.subs.findLastIndex(s => s.type === 'LVLO' || /^C[TI]/.test(s.type)) + 1, 0, entry(1, id));
    get(c, 'LLCT')[0] = entries(c).length;
    lists.set(r.id, c);
  }
}

// Prices: the base value drives both what vendors charge and what they pay. It is fixed in the
// plugin: perks can only change prices by vendor, not by item, so it cannot follow the option.
const items = [], nameIds = new Set();
for (const r of base.recs.MISC) {
  if (!isResource(r) || !get(r, 'DATA').readUInt32LE(0)) continue;
  const c = copy(r), d = get(c, 'DATA');
  d.writeUInt32LE(Math.round(d.readUInt32LE(0) * cfg.priceMult), 0);
  for (const t of ['FULL', 'NNAM', 'DESC']) { const id = get(c, t)?.readUInt32LE(0); if (id) nameIds.add(id); }
  items.push(c);
}

// Days for vendors to restock. The game has one setting for every vendor and item.
const restock = copy(base.recs.GMST.find(r => edid(r) === 'iDaysToRespawnVendor'));
const restockChanged = get(restock, 'DATA').readInt32LE(0) !== cfg.restockDays;
get(restock, 'DATA').writeInt32LE(cfg.restockDays);

// Gameplay option. Texts are the English keys of loc\<lang>.txt.
const TEXTS = [];
const TEXT_ID = 0x00f00000; // Away from the ids of the game's texts.
const text = s => { if (!TEXTS.includes(s)) TEXTS.push(s); return P.u32(TEXT_ID + TEXTS.indexOf(s)); };
const MODES = ['Normal', 'Scarce', 'None'];
const option = {
  type: 'GPOF', flags: 0, id: ID.option, version: 582,
  subs: [sub('EDID', P.zstr('OOS_GPO_Mode')), sub('NNAM', text('Vendor Resources')),
    sub('DNAM', text('Decide whether vendors sell resources and manufactured components.[CRLF][CRLF]Normal: stock of the base game, at the higher prices.[CRLF][CRLF]Scarce: few resources in stock, and only a few units of each. On a planet, its own minerals, gases and liquids are more common.[CRLF][CRLF]None: vendors sell no resources.[CRLF][CRLF]In every mode, resources cost much more and vendors pay much more for yours.[CRLF][CRLF]Vendors change their stock the next time they restock.')),
    sub('TNAM', Buffer.from([1])), sub('VNAM', P.f32(cfg.defaultMode)), sub('WNAM', P.f32(cfg.defaultMode)),
    sub('GPOD', Buffer.concat([P.f32(0), P.f32(2), P.f32(1)])),
    ...MODES.flatMap((m, i) => [sub('VOVS', Buffer.from([0])), sub('VORV', P.f32(i)), sub('RESN', text(m)), sub('VORN', P.f32(cfg.xpBonus[i]))])]
};
const optionGroup = {
  type: 'GPOG', flags: 0, id: ID.optionGroup, version: 582,
  subs: [sub('EDID', P.zstr('OOS_GPOG')), sub('NNAM', text('Out of Stock')), sub('BNAM', Buffer.from([0])), sub('GOGL', P.u32(ID.option))]
};

// Quest with the script and its properties.
const u16 = n => { const x = Buffer.alloc(2); x.writeUInt16LE(n); return x; };
const wstr = s => Buffer.concat([u16(s.length), Buffer.from(s, 'latin1')]);
const obj = id => Buffer.concat([u16(0), u16(0xffff), P.u32(id)]);
const prop = (name, type, value) => Buffer.concat([wstr(name), Buffer.from([type, 1]), value]);
const array = (name, type, list) => prop(name, type, Buffer.concat([P.u32(list.length), ...list]));
const props = [
  prop('OOS_GPO_Mode', 1, obj(ID.option)), prop('VanillaGateAll', 1, obj(ID.vanillaAll)),
  array('VanillaGates', 11, TIERS.map((t, i) => obj(ID.vanilla + i))), array('VanillaSources', 11, vanillaIds.map(obj)),
  array('ScarceGates', 11, SCARCE.map((t, i) => obj(ID.scarce + i))), array('ScarceChances', 14, SCARCE.map(t => P.f32(scarceChance(t))))
];
const vmad = Buffer.concat([u16(6), u16(2), u16(1), wstr(NAME), Buffer.from([0]), u16(props.length), ...props,
  Buffer.from([3]), u16(0), u16(0), u16(0)]);
const quest = {
  type: 'QUST', flags: 0, id: ID.quest, version: 582,
  subs: [sub('EDID', P.zstr('OOS_Quest')), sub('VMAD', vmad), sub('DNAM', Buffer.from('110000000000000000000000', 'hex')), sub('NEXT', Buffer.alloc(0)), sub('ANAM', P.u32(0))]
};

// String tables: option texts (English when loc\<lang>.txt does not exist) and the game's own
// names of the items changed above, in every language of the game.
const ba2 = P.openBa2(path.join(data, 'Starfield - Localization.ba2'));
const strings = path.join(out, 'Strings');
fs.rmSync(strings, { recursive: true, force: true });
fs.mkdirSync(strings, { recursive: true });
for (const lang of ['en', 'es', 'fr', 'de', 'it', 'ja', 'pl', 'ptbr', 'zhhans']) {
  const file = path.join(__dirname, '..', 'loc', `${lang}.txt`), map = new Map();
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const i = line.indexOf('\t');
    if (i < 0) throw new Error(`loc\\${lang}.txt: no tab in line: ${line}`);
    map.set(line.slice(0, i), line.slice(i + 1));
  }
  const table = new Map(TEXTS.map((t, i) => {
    if (map.size && !map.has(t)) throw new Error(`loc\\${lang}.txt: missing translation for: ${t}`);
    return [TEXT_ID + i, (map.get(t) || t).replaceAll('[CRLF]', '\r\n')];
  }));
  const names = P.readStrings(ba2.read(`strings/starfield_${lang}.strings`));
  for (const id of nameIds) {
    if (!names.has(id)) throw new Error(`${lang}: game text ${id.toString(16)} not found`);
    table.set(id, names.get(id));
  }
  for (const ext of ['STRINGS', 'DLSTRINGS', 'ILSTRINGS']) fs.writeFileSync(path.join(strings, `${NAME}_${lang}.${ext}`), P.writeStrings(ext === 'STRINGS' ? table : new Map()));
}

ba2.close();

const groups = [...(restockChanged ? [['GMST', [restock]]] : []), ['GLOB', globals], ['MISC', items], ['LVLI', [...lists.values(), ...newLists]], ['QUST', [quest]], ['GPOF', [option]], ['GPOG', [optionGroup]]];
const hedr = Buffer.concat([P.f32(0.96), P.u32(groups.reduce((n, g) => n + g[1].length + 1, 0)), P.u32((ID.lists & 0xfff) + newLists.length)]);
const tes4 = {
  // Master + Localized + Small.
  type: 'TES4', flags: 0x181, id: 0, version: 582,
  subs: [sub('HEDR', hedr), sub('CNAM', P.zstr('Artioner')),
    sub('SNAM', P.zstr(`Vendors rarely stock resources, and trade them at ${cfg.priceMult === 2 ? 'twice' : `${cfg.priceMult} times`} the price. Explore, mine and build outposts to get what you need. Three modes in Gameplay Options: Normal, Scarce and None.`)),
    sub('MAST', P.zstr('Starfield.esm')), sub('INCC', P.u32(0))]
};
fs.writeFileSync(path.join(out, `${NAME}.esm`), Buffer.concat([P.encode(tes4), ...groups.map(g => P.group(...g))]));

console.log(`Stock lists: ${lists.size} changed, ${newLists.length} new (${leaves} by rarity, ${leaks} entries of other vendor lists)`);
console.log(`Priced items: ${items.length}`);
if (restockChanged) console.log(`TEST BUILD: vendors restock every ${cfg.restockDays} day(s). Set restockDays to the game's value for a release.`);
for (const s of new Set(skipped)) console.log(`  not limited: ${s}`);
