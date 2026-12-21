#!/usr/bin/env node
// Search the mothermachine directory from the command line. No dependencies; Node 18+.
//
//   node search.mjs "invoicing for a freelancer"                 ranked matches, compact
//   node search.mjs "open source notion" --json                  same, as JSON
//   node search.mjs "crm" --vertical smb-ops-crm --effort config-only --operable --limit 5
//   node search.mjs "zendesk" --interface mcp --open             only MCP-driven, only open source
//   node search.mjs "" --adaptable --sort edits                   fewest edits to make it yours first
//   node search.mjs "" --vertical scheduling-staffing                 everything in one vertical
//   node search.mjs --detail usememos--memos                      the full record, trimmed to what matters
//   node search.mjs --vocab                                       fields, values and counts
//   node search.mjs "barbershop software"                         the stack for that kind of business, then listings
//
// Reads index/search.json (one fetch, every listing with its useWhen and alternativeTo text). Falls back to
// index/all.json on older deployments. A query that names a kind of business also reads index/stacks.json. --base overrides the site, e.g. a local checkout served on a port.
import { argv as ARGV, exit } from "node:process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const args = ARGV.slice(2);
export const SORTS = ["relevance", "edits"];
// Every flag the command reads. The parser, --help and the table on agents.html all come from this list, so they agree.
export const CLI_FLAGS = [
  { name: "vertical", takes: "<vertical>", text: "Only this vertical. --vocab lists the values." },
  { name: "effort", takes: "config-only | light-edit | fork-and-modify", text: "How much work it is to make it yours." },
  { name: "operability", takes: "<level>", text: "How an agent drives it: native, official, wrapped, config or gui." },
  { name: "interface", takes: "mcp | api | cli | sdk | config | gui", text: "Only software an agent drives through this interface. mcp also counts a builder's MCP server beside another interface." },
  { name: "operable", takes: "", text: "Only software an agent can operate through an interface." },
  { name: "adaptable", takes: "", text: "Only software with public source and a named surface to change." },
  { name: "open", takes: "", text: "Only open source, by the site's rule." },
  { name: "sort", takes: SORTS.join(" | "), text: "relevance keeps the ranked order and is the default. edits puts the fewest edits to make it yours first." },
  { name: "limit", takes: "<n>", text: "How many results. The default is 8." },
  { name: "json", takes: "", text: "Print JSON instead of text." },
  { name: "detail", takes: "<slug>", text: "One listing's full record, trimmed to what matters." },
  { name: "vocab", takes: "", text: "Every field, its values and how many listings carry each." },
  { name: "base", takes: "<url>", text: "Search another copy of the site, such as a local checkout on a port." },
  { name: "help", takes: "", text: "Print these flags." },
];
const HELP_COL = 40;
export const flagHelp = () => CLI_FLAGS.map(f => { const head = `  --${f.name}${f.takes ? ` ${f.takes}` : ""}`;
  return head.length < HELP_COL ? head.padEnd(HELP_COL) + f.text : `${head}\n${" ".repeat(HELP_COL)}${f.text}`; }).join("\n");
const BOOL = new Set(CLI_FLAGS.filter(f => !f.takes).map(f => f.name));
const flag = n => { const i = args.indexOf(`--${n}`); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith("--") && !BOOL.has(n) ? args[i + 1] : true) : null; };
const base = (flag("base") || "https://mothermachine.ai").replace(/\/$/, "");
const query = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--") && !BOOL.has(args[i - 1].slice(2)))).join(" ").trim();

const STOP = new Set(("a an the for to of and or with my our your i we is are be that this it in on at by from as app apps tool tools software something anything " +
  "open source opensource self hosted selfhosted free alternative alternatives like want need looking find agent agents use using can should could would " +
  "every each month week day replacement instead person people team teams set setup up code touching touch seat seats pay paying bonus create through without " +
  "ops small business company option options good best simple easy way thing things one someone able let lets get got run runs host hosting hostable hosted own " +
  "before there here how does build building built make making place into onto what which where who why already exists exist " +
  // Filler verbs: a person says "take bookings", "send invoices", "manage stock", "keep notes", "handle returns". The verb says
  // nothing about which software; it scored anyway, so "take" alone found a tagline about raw takes and "sending" pulled an HR
  // suite above a booking tool. The noun beside the verb is the need.
  "take takes taking took send sends sending sent manage manages managing management handle handles handling keep keeps keeping " +
  "automate automated automating automatically").split(" "));
// Two-letter words (do, is, my) never name a need, so they are not tokens at all. HR is the exception: it is the whole
// subject of "hr system".
export const SHORT = new Set(["hr"]);
const words = s => String(s || "").toLowerCase().replace(/[^a-z0-9+#. -]/g, " ").split(/[\s/,;:()\-]+/).filter(Boolean);
export const tokens = s => words(s).filter(t => (t.length > 2 || SHORT.has(t)) && !STOP.has(t));
// A light stemmer: strip a plural, then -ing, -ers, -er, so "bookings" and "booking" agree and "invoices" agrees with
// "invoice". "es" comes off only after a sibilant, so "notes" stays "note" and never matches the word "not". The suffix
// comes off only when five letters remain: "booking" stays "booking" rather than becoming "book", which is a ledger
// word in half the finance listings, and "billing" and "selling" keep their meaning the same way.
export const stem = t => t.replace(/(ss|sh|ch|x|z)es$/, "$1").replace(/([^s])s$/, "$1").replace(/(.{5,})(ing|ers|er)$/, "$1");
// Interface words describe how, not what. Half the directory mentions them, so they count as a hint, never a subject.
// Stemmed like the query tokens they are compared with: "server" arrives as "serv", and unstemmed it scored as a subject.
// "system" is "software" by another name: as a subject it put a help desk first for "hr system". As a hint it still tells
// a support ticket system from a shop that sells event tickets.
const HINT = new Set(["api", "rest", "mcp", "cli", "sdk", "server", "docker", "webhook", "webhooks", "system"].map(t => stem(t)));
// "make" is a stop word and also a product. A stop word counts as a product only where a person names one: as the whole
// query, or beside a word for replacing it ("Make alternative", "alternative to Make", "replace Make").
const REPLACING = new Set(["alternative", "alternatives", "replace", "replacing", "replacement", "instead", "vs", "versus"]);
// Every product name in the index, lower-cased, kept with the listings array it came from.
const namesByIndex = new WeakMap();
const productNames = listings => {
  let n = namesByIndex.get(listings);
  if (!n) { n = new Set(listings.flatMap(l => [l.name, ...(l.alternativeTo || [])]).map(x => String(x).toLowerCase())); namesByIndex.set(listings, n); }
  return n;
};
export const queryTerms = (q, listings) => {
  const all = words(q);
  const names = productNames(listings);
  const named = all.filter((w, i) => w.length > 2 && STOP.has(w) && names.has(w) &&
    (all.length === 1 || REPLACING.has(all[i + 1]) || REPLACING.has(all[i - 1]) || (all[i - 1] === "to" && REPLACING.has(all[i - 2]))));
  return [...new Set([...tokens(q), ...named].map(stem))];
};
// Fields a query word can hit, with weight. The third item marks a product field: a hit there is the strongest
// evidence there is, so it must be an exact word ("quickbooks"), never a fragment ("manag" inside "Management").
// needs are the words people use to ask for the software (adr/0026): written to be matched, so a hit there outranks
// the tagline, which happens to say "booking" or not, and sits below a product name, which is the rarest clue of all.
const FIELDS = l => [
  [l.name, 5, true], [(l.alternativeTo || []).join(" "), 5, true], [(l.needs || []).join(" "), 4], [l.tagline || l.summary, 3],
  [(l.useWhen || []).join(" "), 2], [l.vertical, 2], [l.shape, 1], [(l.accounts || []).join(" "), 1],
  [l.a2a ? "a2a" : "", 3],
];
// A query token hits a field when its stem is a word there, or (five letters or more) when one starts with the other:
// "booking" should find "bookings", and "invoice" should find "invoicing", whose stem "invoic" starts "invoice". It must
// start the word: "point" inside "appointments" is a different word, and it found a booking tool for "point of sale".
// A product field keeps its stop words, so that a query naming Make can find the word "Make" there.
const fieldWords = (text, isProduct) => new Set((isProduct ? words(text) : tokens(text)).map(stem));
// Each listing's fields split into words once, then kept with the listing. rank() runs every query word against every
// field of every listing, and splitting the text again each time was nearly all of its cost: 94 ms a query, warm, in
// December 2026, against the 10 ms a Cloudflare Worker on the Free plan may spend (adr/0022).
const prepared = new WeakMap();
const fieldsOf = l => {
  let f = prepared.get(l);
  if (!f) {
    f = FIELDS(l).map(([text, w, isProduct]) => { const ft = fieldWords(text, isProduct); return { text, w, isProduct, ft, ws: words(text), long: [...ft].filter(x => x.length >= 5) }; });
    prepared.set(l, f);
  }
  return f;
};
const hit = (t, f) => f.ft.has(t) || (t.length >= 5 && (f.ws.some(w => w.startsWith(t)) || f.long.some(x => t.startsWith(x))));
// The terms a listing can be found by, each with the words in its fields that reduce to it. tools/build-site.mjs writes
// one file per term from this, so a fetch-only agent reads the same terms rank() matches (build list PR 8).
export function termWords(l) {
  const out = new Map();
  for (const [text, , isProduct] of FIELDS(l)) for (const w of (isProduct ? words(text) : tokens(text))) {
    const t = stem(w);
    if (!out.has(t)) out.set(t, new Set());
    out.get(t).add(w);
  }
  return out;
}
// The words that make up a product's name: its tokens, or the name itself when every word of it is a stop word.
const nameCache = new Map();
const nameWords = p => {
  let n = nameCache.get(p);
  if (!n) { const t = tokens(p); n = (t.length ? t : words(p)).map(stem); nameCache.set(p, n); }
  return n;
};
// Words people use for a need that the records rarely use. They do not score; they name the vertical to browse
// when a search comes back empty or thin, because reading a vertical of 16 is cheaper than guessing.
export const VERTICAL_WORDS = {
  ecommerce: "shop store storefront cart checkout sell selling products catalog merchant orders",
  "notes-knowledge": "notes note wiki knowledge docs documentation memory journal",
  "invoicing-finance": "invoice invoices invoicing accounting bookkeeping ledger expenses budget finance payments billing",
  "support-bookkeeping": "support helpdesk tickets ticketing chat inbox customers",
  "scheduling-staffing": "booking bookings appointments calendar scheduling schedule shifts staff rota availability",
  "video-streaming": "video videos editing clips podcast stream streaming subtitles captions",
  "content-publishing": "blog newsletter publishing cms social posts marketing seo",
  "smb-ops-crm": "crm leads contacts pipeline deals projects tasks hr payroll employees",
  "agent-infrastructure": "workflow workflows automation runtime",
};
export function verticalFor(q) {
  const qt = new Set(tokens(q).map(stem));
  let best = null, n = 0;
  for (const [v, words] of Object.entries(VERTICAL_WORDS)) { const k = words.split(" ").map(stem).filter(w => qt.has(w)).length; if (k > n) { best = v; n = k; } }
  return best;
}

// "agent" and "to" are stop words, so the spelled-out protocol name would otherwise reduce to nothing and match everything.
// Beside A2A, an Agent Card is the protocol's; alone, the words stay plain because some finance products issue cards with that name.
const a2aQuery = q => { const s = String(q || "").replace(/\bagents?[-_ ]?(to|2)[-_ ]?agents?\b/gi, "a2a"); return /\ba2a\b/i.test(s) ? s.replace(/\bagent[- ]cards?\b/gi, " ") : s; };

// "Open source" in a title or an answer is stricter than an open license string: source-available and Commons Clause code
// sits in readable repos, and closedCore marks an open repo around a closed product. Same rule as isOpenSource in build-site.
const OPEN_LICENSE = /^(MIT|Apache-2\.0|(A|L)?GPL-[23]|BSD-|MPL-)/;
const CLOSED_LICENSE = /commons clause|source-available/i;
export const isOpen = l => l.openSource ?? (OPEN_LICENSE.test(l.license || "") && !CLOSED_LICENSE.test(l.license || "") && !l.closedCore);
const hasMcp = l => l.interfaceKind === "mcp" || Boolean(l.mcpServer);
const OP_RANK = { native: 0, official: 0, wrapped: 1, config: 2, gui: 3 };

export function rank(listings, q, filters = {}) {
  const qt = queryTerms(a2aQuery(q), listings);
  // Words that all fell away leave nothing to match. Listing everything would read as an answer, so only a filter,
  // or a query that was empty to begin with, asks for a whole slice.
  if (String(q || "").trim() && !qt.length && !Object.values(filters).some(Boolean)) return [];
  const qset = new Set(qt);
  const subjects = qt.filter(t => !HINT.has(t)).length;
  // A word is rare when fewer than one listing in twenty carries it (six of the 129 listed in November 2026).
  const rare = Math.max(2, Math.floor(listings.length / 20));
  // Words that appear in many listings say little about which one the user means. Weight by rarity.
  const df = Object.fromEntries(qt.map(t => [t, listings.filter(l => fieldsOf(l).some(f => hit(t, f))).length]));
  const rarity = t => 1 / Math.log2(2 + (df[t] || 0));
  // The subject words some listing carries, and the fewest listings any of them is found in.
  const found = qt.filter(t => !HINT.has(t) && df[t]);
  const rarest = Math.min(...found.map(t => df[t]));
  const out = [];
  for (const l of listings) {
    if (filters.vertical && l.vertical !== filters.vertical) continue;
    if (filters.effort && l.effort !== filters.effort) continue;
    if (filters.operability && l.operability !== filters.operability) continue;
    if (filters.operable && !(l.capabilities || []).includes("operable")) continue;
    if (filters.adaptable && !(l.capabilities || []).includes("adaptable")) continue;
    if (filters.interface && !(l.interfaceKind === filters.interface || (filters.interface === "mcp" && hasMcp(l)))) continue;
    if (filters.open && !isOpen(l)) continue;
    let score = 0; const hits = new Set(); const weight = {}; let product = false;
    for (const t of qt) {
      // A word scores by the best field it hits, plus a fifth of any other field: a product named once in alternativeTo
      // outranks the same word mentioned in passing in a tagline and a use-when line, and between two taglines that
      // both say it, the listing that says it again in its use-when lines edges ahead.
      let best = 0, sum = 0;
      // A product is named when every word of its name is in the query. One word of a longer name ("invoice" out of
      // "Invoice Ninja", "management" out of "Jira Service Management") is a strong clue but not a product search: it
      // scores above a tagline word and below the whole name, so GLPI does not lead a search for Jira.
      const names = t => [l.name, ...(l.alternativeTo || [])].some(p => { const pt = nameWords(p); return pt.includes(t) && pt.every(x => qset.has(x)); });
      for (const f of fieldsOf(l)) {
        const { w, isProduct } = f;
        const exact = f.ft.has(t);
        if (exact || (!isProduct && hit(t, f))) {
          const whole = isProduct && exact && names(t);
          const v = HINT.has(t) ? 1 : isProduct && !whole ? 4 : w; sum += v; best = Math.max(best, v); if (whole) product = true;
        }
      }
      // The whole product name beats part of one: "jira" is all of Jira and a third of Jira Service Management.
      if (product && [l.name, ...(l.alternativeTo || [])].some(p => { const pt = nameWords(p); return pt.length === 1 && pt[0] === t; })) best += 1;
      best = best + 0.2 * (sum - best);
      // "mcp" in the query is a need for the interface, not for the word. A listing an agent drives over MCP, or whose
      // builder ships an MCP server beside its API, scores as if the word were a product name.
      if (t === "mcp" && hasMcp(l)) best = 5;
      if (best) { score += best * rarity(t); if (!HINT.has(t)) { hits.add(t); weight[t] = best; } }
    }
    if (!qt.length) score = 1;
    // One incidental common word is not a match. Two distinct words are, a product name is, and a single word is when
    // it is the whole question, or when it is at least half of what was asked and either names the product ("invoice"
    // in Invoice Ninja) or is rare in the directory and sits in the tagline: "booking" alone finds the booking tools,
    // "bookings and invoices" finds both kinds, "manager" finds nothing, "sell" inside one use-when line does not drag
    // a listing in, and one word out of "church membership database" is not an answer to it. A two-need question thus
    // prefers a listing that is the answer to one need over one that brushes both; a longer question that matches one
    // word is better served by the vertical hint.
    // When three words or more of the question are found in the directory, two common words are not a match either:
    // "system" and "online" found an assembly tool for "learning management system for online courses". One of the two
    // must be rare and sit in the tagline or above. And when every word of such a question is found, one word is a match
    // when it is the rarest of them and sits in the needs or a product name: "course" is that question's subject, and the
    // course platform answers it. A word no listing carries ("fleet", "dental") says the directory lacks the subject, so
    // a lone rare word is not an answer to that question.
    const lone = [...hits][0];
    const rareHit = t => (df[t] || 0) <= rare && weight[t] >= 3;
    const strong = (hits.size >= 2 && (found.length <= 2 || hits.size >= 3 || [...hits].some(rareHit))) || product ||
      (subjects <= 1 && hits.size === 1) ||
      (hits.size === 1 && subjects <= 2 && (weight[lone] >= 4 || rareHit(lone))) ||
      (hits.size === 1 && found.length >= 3 && found.length === subjects && weight[lone] >= 4 && rareHit(lone) && df[lone] === rarest);
    if (score > 0 && (strong || !qt.length)) out.push({ ...l, score: +score.toFixed(2), matched: [...hits], product });
  }
  // Ties: an interface an agent can drive beats screen control (CONTEXT.md sorts GUI last), then less effort, then name.
  out.sort((a, b) => b.score - a.score || (OP_RANK[a.operability] ?? 4) - (OP_RANK[b.operability] ?? 4) || (a.effortRank ?? 9) - (b.effortRank ?? 9) || a.name.localeCompare(b.name));
  return subjects >= 2 ? coverTop(out) : out;
}
// A question with two needs ("bookings and invoices") has listings that answer one or the other, and the need with the most
// record text crowds the top. So the first three results cover as many matched words as the whole list does: each slot takes
// the best remaining listing that matches a word the slots above it do not, else the best remaining. Below the third slot the
// order is by score alone, and a listing never enters the top three that was not a match on its own.
function coverTop(out) {
  const top = [], covered = new Set(); let rest = out;
  for (let i = 0; i < 3 && rest.length; i++) {
    const next = rest.find(r => r.matched.some(t => !covered.has(t))) || rest[0];
    top.push(next); for (const t of next.matched) covered.add(t); rest = rest.filter(r => r !== next);
  }
  return [...top, ...rest];
}

// The products a query names that have a compare page, so the answer can link it.
export function alternativesPages(results, q, products) {
  const qt = new Set(queryTerms(q, results));
  const named = new Set();
  // The whole product name must be in the query: "jira" names Jira, not Jira Service Management.
  for (const r of results) if (r.product) for (const p of r.alternativeTo || []) { const pt = nameWords(p); if (pt.length && pt.every(t => qt.has(t))) named.add(p); }
  return (products || []).filter(p => p.page && named.has(p.product)).map(p => ({ product: p.product, page: p.page }));
}

// Words that name a kind of business. Only a query with one of them fetches index/stacks.json, so every word of
// every stack's slug must be here; tools/build-site.test.mjs fails when a new stack is missing.
export const BUSINESS_WORDS = ("barbershop freelancer salon spa bakery cafe coffeeshop restaurant brewery florist gym studio " +
  "clinic dentist dental physio therapist vet photographer tutor consultant consultancy agency contractor plumber electrician " +
  "cleaner landscaper mechanic garage realtor lawyer accountant").split(" ");
// The spellings of one word a person might use for another: "barbers" for barbershop, "freelancing" for freelancer.
// Two words agree when a form of one is a form of the other, or when one starts with the other and the shorter has
// five letters or more. "barb" is too short to mean barbershop.
const forms = w => new Set([w, w.replace(/([^s])s$/, "$1"), stem(w)]);
const agree = (a, b) => { for (const x of forms(a)) for (const y of forms(b)) { const [s, l] = x.length <= y.length ? [x, y] : [y, x]; if (s === l || (s.length >= 5 && l.startsWith(s))) return true; } return false; };
export const namesBusiness = q => words(q).some(w => BUSINESS_WORDS.some(b => agree(w, b)));
// The stacks a query names. Like a compare page, the whole slug must be in the query: a generic word in a stack's
// title ("practice" in "a freelance practice") must not find it for "dental practice software".
export function stacksFor(q, stacks) {
  const qw = words(q);
  return (stacks || []).filter(s => { const sw = String(s.slug || "").split("-").filter(Boolean); return sw.length && sw.every(k => qw.some(w => agree(w, k))); });
}
// A stack as the answer carries it: its page, its Markdown twin, and the listing for each job. fit is the set of slugs
// that pass the search's filters, or null without filters. The stack still answers the business, so a job whose listing
// falls outside the filters is marked, not dropped: the user learns which part does not meet what they asked for.
export const stackOf = (s, base, fit = null) => ({ slug: s.slug, name: s.name, page: `${base}/${s.page}`, markdown: `${base}/${s.markdown}`,
  roles: (s.roles || []).map(r => ({ job: r.job, listing: r.listing, name: r.name, ...(fit ? { fits: fit.has(r.listing) } : {}) })) });
// The slugs that pass the filters, or null when none is set.
export const fitting = (listings, filters) => Object.values(filters).some(Boolean) ? new Set(rank(listings, "", filters).map(l => l.slug)) : null;
// One more small fetch, only when the query names a kind of business. An older site has no stacks index; say nothing then.
export async function stacksFrom(base, q, fit = null) {
  if (!namesBusiness(q)) return [];
  try { return stacksFor(q, (await get(base, "index/stacks.json")).stacks).map(s => stackOf(s, base, fit)); } catch { return []; }
}

export async function get(base, path) {
  const r = await fetch(`${base}/${path}`, { headers: { "accept": "application/json" } });
  if (!r.ok) throw Object.assign(new Error(`${r.status} ${base}/${path}`), { status: r.status });
  return r.json();
}

export const EFFORT_RANK = { "config-only": 0, "light-edit": 1, "fork-and-modify": 2 };
// The search index with effortRank attached; falls back to index/all.json on older deployments.
export async function loadIndex(base) {
  let idx; try { idx = await get(base, "index/search.json"); } catch (e) { if (e.status !== 404) throw e; idx = await get(base, "index/all.json"); }
  return { count: idx.count, listings: idx.listings.map(l => ({ ...l, effortRank: EFFORT_RANK[l.effort] })) };
}
// The full record trimmed to what an adopter or agent decides on.
export function detailOf(l, base) {
  return { slug: l.slug, name: l.name, tagline: l.tagline, description: l.description, page: `${base}/${l.url}`, capabilities: l.capabilities, vertical: l.vertical, shape: l.shape,
    useWhen: l.useWhen, alternativeTo: l.alternativeTo, gotchas: l.gotchas, accounts: l.accounts,
    // listing.activity holds the repo figures; the top-level copies go in format version 3. Older deployments have only those.
    repo: l.repos?.[0] ? { url: l.repos[0].url, license: l.repos[0].license, stars: l.activity?.repos?.[0]?.stars ?? l.repos[0].stars, lastCommit: l.activity?.repos?.[0]?.lastCommit ?? l.repos[0].lastCommit } : null,
    closedCore: l.closedCore ?? null,
    editions: (l.editions || []).map(e => ({ name: e.name, price: e.price, open: e.open, get: (e.distributions || []).map(d => d.command || d.image || d.url).filter(Boolean) })),
    adaptable: l.customization ? { effort: l.customization.effort, editCount: l.customization.editCount, summary: l.customization.summary, envVars: l.customization.envVars, configFiles: l.customization.configFiles, promptFiles: l.customization.promptFiles } : null,
    operable: l.interface ? { operability: l.operability, interface: l.interface, mcpServer: l.mcpServer ?? null, coverage: l.coverage, reach: l.reach, recommendedWrapper: l.recommendedWrapper } : null,
    a2a: l.a2a ?? null,
    // verdict is the curator's: approve, dispute, or unverified. Most records are unverified; say so when quoting them.
    verdict: l.research?.verdict ?? null,
    confidence: l.confidence, openQuestions: l.openQuestions, lastActivity: l.activity?.lastActivity ?? l.lastActivity,
    // A listing with no repo has its activity checked by hand, so its last check is the date, as on the site.
    activityAsOf: l.activity?.fetchedAt ?? l.activityCheckedOn ?? (l.repos?.length ? null : l.lastCheckedAt) ?? null };
}
// One wording for the CLI, the MCP server and the site (tools/build-site.mjs imports these). The edit count leads because
// it tells listings apart; most are config only. Reach was read from docs unless every job was run against a live copy.
const EFFORT_WORDS = { "config-only": "config only", "light-edit": "light edit", "fork-and-modify": "fork and modify" };
export const yoursWords = l => !l?.effort ? null
  : l.editCount == null ? EFFORT_WORDS[l.effort] ?? l.effort : `${l.editCount} ${l.editCount === 1 ? "edit" : "edits"} · ${EFFORT_WORDS[l.effort] ?? l.effort}`;
export const reachWords = s => s?.total ? `${s.reachable} of ${s.total} jobs, ${s.method === "exercised" ? "tested" : "from docs"}` : null;
// Fewest edits first; a listing with nothing to edit goes last. Array sort is stable, so ties keep the ranked order.
export function sortResults(list, sort = "relevance") {
  if (!SORTS.includes(sort)) throw new Error(`sort must be one of ${SORTS.join(", ")}`);
  const edits = l => l.effort && l.editCount != null ? l.editCount : Infinity;
  return sort === "edits" ? [...list].sort((a, b) => edits(a) - edits(b)) : [...list];
}
export const licenseText = l => `${l.license || "Closed source"}${l.closedCore ? " · core closed" : ""}`;
export function line(l, base) {
  const caps = (l.capabilities || []).map(c => c[0].toUpperCase()).join("+");
  const yours = yoursWords(l) || "–", reach = reachWords(l.reachSummary);
  const agent = l.operability ? `${l.operability}/${l.interfaceKind || "?"}${l.mcpServer && l.interfaceKind !== "mcp" ? "+mcp" : ""}${reach ? `, ${reach}` : l.coverage ? ` ${l.coverage}` : ""}` : "–";
  return `${l.slug}\n  ${l.tagline || l.summary}\n  ${caps} · yours: ${yours} · agent: ${agent} · ${licenseText(l)}${l.a2a ? ` · A2A: ${l.a2a}` : ""}${l.paid ? " · paid edition" : ""}${(l.alternativeTo || []).length ? ` · alt to ${l.alternativeTo.join(", ")}` : ""}\n  ${base}/${l.url}  json: ${base}/apps/${l.slug}.json`;
}
export const stackLine = s => `Stack: ${s.name}\n  ${s.roles.map(r => `${r.job}: ${r.name}${r.fits === false ? " (outside your filters)" : ""}`).join(" · ")}\n  ${s.page}  md: ${s.markdown}`;
// What to say when a search finds nothing or little. A weak match printed as an answer misleads, so the answer is the
// vertical the words point at with its listing count, which a vertical filter and an empty query lists whole, and the
// public issue form for a need nothing met. The CLI and the MCP server carry the same data. Submissions on the site are
// not open, and the main repository is private, so the form lives on the public skill mirror (tools/mirror-issue-form.yml).
export function nearest(q, listings = []) {
  const v = verticalFor(q);
  return v ? { vertical: v, count: listings.filter(l => l.vertical === v).length } : null;
}
// The person opens the link, reads the prefilled form and files it with their own GitHub account; the agent files nothing.
export const reportLink = q => {
  const need = String(q || "").trim();
  const params = new URLSearchParams({ template: "missing-software.yml", ...(need ? { title: `Missing: ${need}`, need } : {}) });
  return `https://github.com/Ramp-Jet/mothermachine-skill/issues/new?${params.toString().replace(/\+/g, "%20")}`;
};
export function hint(q, listings = [], base = "https://mothermachine.ai") {
  const n = nearest(q, listings);
  const browse = n ? `The nearest vertical is ${n.vertical} (${n.count} listing${n.count === 1 ? "" : "s"}); an empty query filtered to vertical ${n.vertical} lists it whole.`
    : "No vertical matches these words; try fewer words, the name of the product to replace, or --vocab for the verticals.";
  return `${browse} If nothing fits, ask the user whether to report the need; this link opens a prefilled issue they can read and file: ${reportLink(q)}`;
}

async function main() {
  if (flag("help")) { console.log(`node search.mjs "<need>" [flags]\n\n${flagHelp()}`); return; }
  if (flag("vocab")) { const v = await get(base, "index/vocab.json"); for (const f of v.fields) console.log(`${f.name}: ${f.values.map(x => `${x.value} (${x.count})`).join(", ")}`); return; }
  if (flag("detail")) {
    const { listing: l } = await get(base, `apps/${flag("detail")}.json`);
    console.log(JSON.stringify(detailOf(l, base), null, flag("json") ? 0 : 2)); return;
  }
  const idx = await loadIndex(base);
  const listings = idx.listings;
  const filters = { vertical: flag("vertical"), effort: flag("effort"), operability: flag("operability"), operable: !!flag("operable"), adaptable: !!flag("adaptable"), interface: flag("interface"), open: !!flag("open") };
  const limit = Number(flag("limit") || 8);
  const all = sortResults(rank(listings, query, filters), flag("sort") || "relevance");
  const res = all.slice(0, limit);
  // The compare page is the best single link for a named product. One more small fetch, only when a product was named.
  let compare = [];
  if (res.some(r => r.product)) { try { compare = alternativesPages(res, query, (await get(base, "index/alternatives.json")).products); } catch { compare = []; } }
  const stacks = await stacksFrom(base, query, fitting(listings, filters));
  if (flag("json")) { console.log(JSON.stringify({ base, query, filters, count: res.length, stacks, compare: compare.map(c => ({ ...c, page: `${base}/${c.page}` })), results: res.map(({ effortRank, ...r }) => ({ ...r, yours: yoursWords(r), reach: reachWords(r.reachSummary) })) })); return; }
  // A stack answers a business better than any one listing, so it comes first, and it stands even when no listing matched.
  for (const s of stacks) console.log(stackLine(s) + "\n");
  if (!res.length) { if (!stacks.length) console.log(`Nothing in the directory clears the bar for "${query}". ${hint(query, listings, base)}`); return; }
  console.log(`${res.length} match${res.length === 1 ? "" : "es"} for "${query}" (${idx.count} listings searched)\n`);
  for (const l of res) console.log(line(l, base) + "\n");
  for (const c of compare) console.log(`Compare every ${c.product} alternative: ${base}/${c.page}`);
  if (all.length < 3 && query && !stacks.length) console.log(`Thin result: only ${all.length} listing${all.length === 1 ? "" : "s"} clear${all.length === 1 ? "s" : ""} the bar. ${hint(query, listings, base)}`);
}
// Run main() only when this file is the command, not when imported by the tests. Compare real paths:
// a skills folder reached through a symlink (macOS /var is one) would otherwise never match.
const same = (a, b) => { try { return realpathSync(a) === realpathSync(b); } catch { return false; } };
export const cli = () => main().catch(e => { console.error(`mothermachine search failed: ${e.message}`); exit(1); });
if (ARGV[1] && same(ARGV[1], fileURLToPath(import.meta.url))) cli();
