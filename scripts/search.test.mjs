// node --test skills/mothermachine/scripts/search.test.mjs
import test from "node:test"; import assert from "node:assert/strict";
import { rank, detailOf, line } from "./search.mjs";
// The newer exports come through the namespace so that, before they exist, each test fails on its own behavior.
import * as S from "./search.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFile } from "node:child_process";
import http from "node:http";
import { fileURLToPath } from "node:url";
const L = [
  { slug: "a--notes", name: "Notely", tagline: "Self-hosted note taking", useWhen: ["I keep notes in markdown"], alternativeTo: ["Notion"], vertical: "notes-knowledge", capabilities: ["adaptable", "operable"], effort: "config-only", operability: "official", paid: false },
  { slug: "b--books", name: "Ledgerly", tagline: "Double-entry accounting for freelancers", useWhen: ["I invoice clients monthly"], alternativeTo: ["QuickBooks"], vertical: "invoicing-finance", capabilities: ["adaptable"], effort: "light-edit", operability: null, paid: true },
  { slug: "c--crm", name: "Dealflow", tagline: "CRM for small teams", useWhen: [], alternativeTo: ["HubSpot"], vertical: "smb-ops-crm", capabilities: ["operable"], effort: null, operability: "native", paid: false },
];
test("alternative-to names outrank incidental words", () => { assert.equal(rank(L, "open source notion")[0].slug, "a--notes"); assert.equal(rank(L, "quickbooks replacement")[0].slug, "b--books"); });
test("use-when phrases match a need in the user's words", () => { assert.equal(rank(L, "I need to invoice my clients")[0].slug, "b--books"); });
test("filters narrow before ranking", () => {
  assert.deepEqual(rank(L, "", { operable: true }).map(l => l.slug).sort(), ["a--notes", "c--crm"]);
  assert.deepEqual(rank(L, "", { effort: "config-only" }).map(l => l.slug), ["a--notes"]);
  assert.deepEqual(rank(L, "", { vertical: "smb-ops-crm" }).map(l => l.slug), ["c--crm"]);
});
test("no match returns empty rather than everything", () => { assert.deepEqual(rank(L, "kubernetes operator"), []); });
test("a single incidental word is below the threshold", () => {
  const L2 = [{ slug: "x--chat", name: "Chatter", tagline: "Live chat platform", useWhen: ["basic auth with an operator key"], alternativeTo: [], vertical: "support-bookkeeping", capabilities: ["operable"], paid: false }];
  assert.deepEqual(rank(L2, "kubernetes operator for rocket telemetry"), []);
  assert.equal(rank(L2, "live chat")[0].slug, "x--chat", "two matched words still rank");
});
test("interface words are hints, not subjects", () => {
  const L3 = [
    { slug: "s--shop", name: "Shoply", tagline: "Ecommerce with a REST API and MCP server", useWhen: ["I run a store and want an api"], alternativeTo: [], vertical: "ecommerce", capabilities: ["operable"], paid: false },
    { slug: "h--desk", name: "Deskly", tagline: "Helpdesk and ticketing", useWhen: ["my support inbox is a mess"], alternativeTo: [], vertical: "support-bookkeeping", capabilities: ["operable"], paid: false },
  ];
  const r = rank(L3, "helpdesk with an api my agent can use");
  assert.equal(r[0].slug, "h--desk");
  assert.ok(!r.some(x => x.slug === "s--shop"), "api alone does not make a match");
});
test("a long request in the user's words ranks the named product and the subject above generic overlap", () => {
  const V = [
    { slug: "k--time", name: "Kimai", tagline: "Self-hosted time tracking for teams", useWhen: ["my team logs hours", "open source timesheets"], alternativeTo: [], vertical: "scheduling-staffing", capabilities: ["adaptable", "operable"], paid: true },
    { slug: "g--gauzy", name: "Gauzy", tagline: "Open source business management platform for teams", useWhen: ["agency ops in one place"], alternativeTo: [], vertical: "scheduling-staffing", capabilities: ["adaptable", "operable"], paid: true },
    { slug: "c--caldiy", name: "Cal.diy", tagline: "Scheduling infrastructure, MIT edition", useWhen: ["I want a Calendly-style booking page I own"], alternativeTo: [], vertical: "scheduling-staffing", capabilities: ["adaptable", "operable"], paid: true },
    { slug: "e--easy", name: "Easy!Appointments", tagline: "Self-hosted appointment booking for several providers with a REST API", useWhen: ["my agent checks availability and books clients"], alternativeTo: [], vertical: "scheduling-staffing", capabilities: ["adaptable", "operable"], paid: false },
  ];
  const r = rank(V, "we're paying for Calendly team seats, something open source to self-host that our ops person could set up without touching code, bonus if our agent can create bookings");
  assert.deepEqual(r.slice(0, 2).map(x => x.slug).sort(), ["c--caldiy", "e--easy"], JSON.stringify(r.map(x => [x.slug, x.score, x.matched])));
  assert.equal(rank(V, "calendly")[0].slug, "c--caldiy", "hyphenated Calendly-style must match");
});

test("the script runs as a command when invoked through a symlinked path, as a skills folder under a symlink is", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mm-skill-"));
  const link = path.join(dir, "linked");
  fs.symlinkSync(path.dirname(fileURLToPath(import.meta.url)), link);
  // An unreachable base makes main() fail fast and loudly; with a broken guard main() never runs and nothing is printed.
  const r = spawnSync(process.execPath, [path.join(link, "search.mjs"), "invoice", "--base", "http://127.0.0.1:9"], { encoding: "utf8", timeout: 20000 });
  assert.equal(r.status, 1, `expected the search to run and fail on the unreachable base; stdout=${JSON.stringify(r.stdout)} stderr=${JSON.stringify(r.stderr)}`);
  assert.match(r.stderr, /mothermachine search failed/);
});
test("A2A words find listings that record A2A support, and no others", () => {
  const withA2a = [...L, { slug: "d--gateway", name: "Portly", tagline: "A gateway for paid APIs", useWhen: [], alternativeTo: [], vertical: "ecommerce", capabilities: ["operable"], effort: null, operability: "official", coverage: "partial", interfaceKind: "mcp", a2a: "server" }];
  assert.deepEqual(rank(withA2a, "a2a").map(r => r.slug), ["d--gateway"]);
  assert.equal(rank(withA2a, "agent2agent")[0]?.slug, "d--gateway");
  assert.deepEqual(rank(L, "a2a"), []);
});
test("the headline phrase finds A2A listings instead of every listing", () => {
  const withA2a = [...L, { slug: "d--gateway", name: "Portly", tagline: "A gateway for paid APIs", useWhen: [], alternativeTo: [], vertical: "ecommerce", capabilities: ["operable"], a2a: "server" }];
  for (const q of ["agent-to-agent", "agent to agent", "agents to agents", "agent_to_agent", "agent to agent software", "Agent2Agent"]) assert.deepEqual(rank(withA2a, q).map(r => r.slug), ["d--gateway"], q);
});
test("with A2A in the query, an Agent Card means the protocol's, not a payment card", () => {
  const cards = [{ slug: "e--pay", name: "Payly", tagline: "Spend management with agent cards", useWhen: ["I issue a card"], alternativeTo: [], vertical: "invoicing-finance", capabilities: ["operable"], a2a: null },
    { slug: "d--gateway", name: "Portly", tagline: "A gateway for paid APIs", useWhen: [], alternativeTo: [], vertical: "ecommerce", capabilities: ["operable"], a2a: "server" }];
  assert.equal(rank(cards, "a2a agent card")[0].slug, "d--gateway");
  assert.deepEqual(rank(cards, "agent card").map(r => r.slug), ["e--pay"], "without A2A the words keep their plain meaning");
});
test("the detail view and the result line carry A2A support", () => {
  const a2a = { role: "server", status: "experimental", protocolVersion: "1.0", bindings: ["JSONRPC"], agentCard: null, cardPath: "/.well-known/agent-card.json", url: "https://acme.example/a2a", official: true, evidence: "seen" };
  assert.deepEqual(detailOf({ slug: "d", url: "apps/d.html", a2a }, "https://x").a2a, a2a);
  assert.equal(detailOf({ slug: "d", url: "apps/d.html" }, "https://x").a2a, null);
  assert.match(line({ slug: "d", url: "apps/d.html", tagline: "t", capabilities: ["operable"], a2a: "server" }, "https://x"), /A2A: server/);
  assert.doesNotMatch(line({ slug: "d", url: "apps/d.html", tagline: "t", capabilities: ["operable"], a2a: null }, "https://x"), /A2A/);
});

// Cases below came from running the live index on November 4, 2026 (PR evidence has the before and after output).
const LIVE = [
  { slug: "clawbolt", name: "Clawbolt", tagline: "Messaging-first assistant for tradespeople: estimates, QuickBooks invoices and calendar from a text thread", useWhen: ["I want QuickBooks invoices sent from a text thread"], alternativeTo: ["Jobber", "Housecall Pro"], vertical: "invoicing-finance", capabilities: ["adaptable"], effort: "config-only", operability: null, interfaceKind: null, license: "Apache-2.0", paid: false },
  { slug: "ninja", name: "Invoice Ninja", tagline: "Self-hostable invoicing, quotes, expenses and time tracking with a complete REST API", useWhen: ["I bill clients and want a REST API"], alternativeTo: ["FreshBooks", "QuickBooks", "Zoho Invoice"], vertical: "invoicing-finance", capabilities: ["adaptable", "operable"], effort: "config-only", operability: "official", interfaceKind: "api", license: "Elastic-2.0", paid: true },
  { slug: "chatwoot", name: "Chatwoot", tagline: "Omnichannel support desk with documented APIs", useWhen: ["I am leaving Zendesk and want my agent on the Application API"], alternativeTo: ["Intercom", "Zendesk", "Freshdesk"], vertical: "support-bookkeeping", capabilities: ["adaptable", "operable"], effort: "config-only", operability: "official", interfaceKind: "api", license: "MIT", paid: false },
  { slug: "rt", name: "RT", tagline: "Enterprise ticket tracker with a Builder-shipped MCP server", useWhen: [], alternativeTo: ["Zendesk", "Jira Service Management"], vertical: "support-bookkeeping", capabilities: ["adaptable", "operable"], effort: "config-only", operability: "official", interfaceKind: "mcp", license: "GPL-2.0", paid: true },
  { slug: "postiz", name: "Postiz", tagline: "Self-hosted social scheduler with a public API and an in-repo MCP server", useWhen: [], alternativeTo: ["Buffer"], vertical: "content-publishing", capabilities: ["adaptable", "operable"], effort: "config-only", operability: "official", interfaceKind: "api", mcpServer: true, license: "AGPL-3.0", paid: true },
  { slug: "glpi", name: "GLPI", tagline: "ITIL service desk and asset manager with a REST API", useWhen: [], alternativeTo: ["ServiceNow", "Jira Service Management"], vertical: "support-bookkeeping", capabilities: ["adaptable", "operable"], effort: "config-only", operability: "official", interfaceKind: "api", license: "GPL-3.0", paid: false },
  { slug: "plane", name: "Plane", tagline: "Open-source project management with the Builder's own MCP server", useWhen: [], alternativeTo: ["Jira", "Linear", "Asana"], vertical: "smb-ops-crm", capabilities: ["adaptable", "operable"], effort: "config-only", operability: "official", interfaceKind: "mcp", license: "AGPL-3.0", paid: false },
  { slug: "agentdesk", name: "Agent Desk", tagline: "AI help desk with tickets", useWhen: [], alternativeTo: ["Intercom", "Zendesk"], vertical: "support-bookkeeping", capabilities: ["adaptable", "operable"], effort: "config-only", operability: "gui", interfaceKind: "gui", license: "Apache-2.0", paid: false },
  { slug: "writefreely", name: "WriteFreely", tagline: "Minimalist federated blogging server", useWhen: ["I publish essays"], alternativeTo: ["Medium"], vertical: "content-publishing", capabilities: ["operable"], effort: null, operability: "official", interfaceKind: "api", license: "AGPL-3.0", paid: false },
  { slug: "joplin", name: "Joplin", tagline: "Open-source notes app with an in-app MCP server", useWhen: ["my agent reads and writes my notes"], alternativeTo: ["Evernote"], vertical: "notes-knowledge", capabilities: ["operable"], effort: null, operability: "official", interfaceKind: "mcp", license: "AGPL-3.0-or-later", paid: true },
  { slug: "outline", name: "Outline", tagline: "Team knowledge base and wiki with a REST API", useWhen: [], alternativeTo: ["Notion", "Confluence"], vertical: "notes-knowledge", capabilities: ["adaptable", "operable"], effort: "config-only", operability: "official", interfaceKind: "mcp", license: "BUSL-1.1", paid: true },
  { slug: "bookstack", name: "BookStack", tagline: "Documentation wiki with a token REST API", useWhen: [], alternativeTo: ["Confluence", "Notion"], vertical: "notes-knowledge", capabilities: ["adaptable", "operable"], effort: "config-only", operability: "official", interfaceKind: "api", license: "MIT", paid: false },
  { slug: "firefly", name: "Firefly III", tagline: "Self-hosted personal finance manager with a REST API", useWhen: [], alternativeTo: ["YNAB"], vertical: "invoicing-finance", capabilities: ["adaptable", "operable"], effort: "config-only", operability: "official", interfaceKind: "api", license: "AGPL-3.0", paid: false },
  { slug: "brightbean", name: "BrightBean", tagline: "Social media manager for agencies with an in-repo MCP app", useWhen: [], alternativeTo: ["Buffer"], vertical: "content-publishing", capabilities: ["adaptable", "operable"], effort: "config-only", operability: "official", interfaceKind: "mcp", license: "AGPL-3.0", paid: false },
  { slug: "sanity", name: "Sanity", tagline: "Hosted structured-content backend with an open-source Studio", useWhen: [], alternativeTo: ["Contentful"], vertical: "content-publishing", capabilities: ["adaptable", "operable"], effort: "light-edit", operability: "official", interfaceKind: "mcp", license: "MIT", closedCore: "Content Lake is hosted and closed", paid: true },
];
test("a product named in alternativeTo outranks the same word mentioned in passing", () => {
  assert.equal(rank(LIVE, "quickbooks replacement for a small business")[0].slug, "ninja");
});
test("a lone common word in a tagline or name is not a match", () => {
  assert.deepEqual(rank(LIVE, "self-hosted password manager"), [], "manager alone does not find the asset manager");
  assert.deepEqual(rank(LIVE, "how do I write a recursive fibonacci in python"), [], "write does not find WriteFreely by its name");
});
test("a word matches the start of a longer word, in either spelling, and never its middle", () => {
  const W = [
    { slug: "i--ing", name: "Ledgerish", tagline: "Invoicing for freelancers", useWhen: [], alternativeTo: [], vertical: "invoicing-finance", capabilities: ["adaptable"], effort: "config-only" },
    { slug: "b--book", name: "Slotly", tagline: "Appointments for clinics", useWhen: ["clients book appointments online"], alternativeTo: [], vertical: "scheduling-staffing", capabilities: ["adaptable"], effort: "config-only" },
  ];
  assert.equal(rank(W, "invoice")[0]?.slug, "i--ing", "invoice finds a tagline that only says invoicing");
  assert.equal(rank(W, "invoices")[0]?.slug, "i--ing");
  assert.deepEqual(rank(W, "point of sale"), [], "point does not hit the middle of appointments");
});
test("notes stays notes: the stemmer never turns a plural into another word", () => {
  const r = rank(LIVE, "a place for my notes that my agent can read and write");
  assert.equal(r[0].slug, "joplin", JSON.stringify(r.map(x => [x.slug, x.matched])));
  assert.ok(!r.some(x => x.slug === "writefreely"), "nothing about notes points at a blogging server");
});
test("mcp in the query ranks MCP-driven listings first, including a builder MCP beside an API", () => {
  const r = rank(LIVE, "open source zendesk alternative with mcp");
  assert.equal(r[0].slug, "rt", JSON.stringify(r.map(x => [x.slug, x.score])));
  assert.ok(r.findIndex(x => x.slug === "chatwoot") > r.findIndex(x => x.slug === "rt"));
  assert.equal(rank(LIVE, "social scheduler with mcp")[0].slug, "postiz", "mcpServer counts as MCP");
});
test("--interface mcp honors mcpServer, --open applies the site's open source rule", () => {
  assert.deepEqual(rank(LIVE, "", { interface: "mcp" }).map(x => x.slug).sort(), ["brightbean", "joplin", "outline", "plane", "postiz", "rt", "sanity"]);
  assert.deepEqual(rank(LIVE, "notion wiki", { open: true }).map(x => x.slug), ["bookstack"], "BUSL is not open source");
  assert.equal(S.isOpen({ license: "MIT", closedCore: "the backend" }), false, "an open repo around a closed product is not open source");
  assert.equal(S.isOpen({ license: "MIT with Commons Clause" }), false);
  assert.equal(S.isOpen({ license: "AGPL-3.0", openSource: true }), true, "the index flag wins when the build provides it");
});
test("ties break on operability: screen control sorts last", () => {
  const r = rank(LIVE, "open source zendesk alternative");
  assert.equal(r.at(-1).slug, "agentdesk", JSON.stringify(r.map(x => [x.slug, x.score])));
});
test("jira names Jira, so Plane leads Jira Service Management tools and the compare link is Jira's", () => {
  const r = rank(LIVE, "jira alternative for sprint planning");
  assert.equal(r[0].slug, "plane");
  const products = [{ product: "Jira", page: "alternatives/jira.html" }, { product: "Jira Service Management", page: "alternatives/jira-service-management.html" }, { product: "Zendesk", page: null }];
  assert.deepEqual(S.alternativesPages(r, "jira alternative for sprint planning", products), [{ product: "Jira", page: "alternatives/jira.html" }]);
  assert.deepEqual(S.alternativesPages(rank(LIVE, "zendesk"), "zendesk", products), [], "a product without a page gets no link");
});
test("a thin or empty search names the vertical the words point at", () => {
  assert.equal(S.verticalFor("sell t-shirts online"), "ecommerce");
  assert.equal(S.verticalFor("kubernetes operator"), null);
  const L9 = [{ vertical: "ecommerce" }, { vertical: "ecommerce" }, { vertical: "notes-knowledge" }];
  assert.match(S.hint("sell t-shirts online", L9, "https://x"), /nearest vertical is ecommerce \(2 listings\)/);
  const report = "https://github.com/Ramp-Jet/mothermachine-skill/issues/new?template=missing-software.yml&title=Missing%3A%20sell%20t-shirts%20online&need=sell%20t-shirts%20online";
  assert.equal(S.reportLink("sell t-shirts online"), report, "the link opens the public issue form with the need filled in");
  assert.ok(S.hint("sell t-shirts online", L9, "https://x").endsWith(report), "the issue form is the way in for missing software, not the closed submit page");
  assert.match(S.hint("sell t-shirts online", L9, "https://x"), /ask the user/i, "nothing is filed without the user");
  assert.doesNotMatch(S.hint("sell t-shirts online", L9, "https://x"), /submit\.html/);
  assert.deepEqual(S.nearest("sell t-shirts online", L9), { vertical: "ecommerce", count: 2 });
  assert.equal(S.nearest("kubernetes operator", L9), null);
  assert.match(S.hint("kubernetes operator"), /fewer words/);
});
test("the result line says closed source and core closed, and the detail carries closedCore, mcpServer and the verdict", () => {
  assert.match(line({ slug: "z", url: "apps/z.html", tagline: "t", capabilities: ["operable"], license: null }, "https://x"), /Closed source/);
  assert.match(line(LIVE.find(l => l.slug === "sanity"), "https://x"), /MIT · core closed/);
  assert.match(line(LIVE.find(l => l.slug === "postiz"), "https://x"), /official\/api\+mcp/);
  const d = detailOf({ slug: "s", url: "apps/s.html", closedCore: "the backend", interface: { kind: "api" }, mcpServer: { url: "https://m" }, research: { verdict: "dispute" } }, "https://x");
  assert.equal(d.closedCore, "the backend"); assert.deepEqual(d.operable.mcpServer, { url: "https://m" }); assert.equal(d.verdict, "dispute");
  assert.equal(detailOf({ slug: "s", url: "apps/s.html" }, "https://x").verdict, null);
});
test("a query of only stop words finds nothing, unless a filter says what to list", () => {
  for (const q of ["is there one already", "what can I build", "best one to run", "alternative"]) assert.deepEqual(rank(L, q), [], q);
  assert.deepEqual(rank(L, "open source", { vertical: "smb-ops-crm" }).map(l => l.slug), ["c--crm"], "the words add nothing, the filter still lists its slice");
  assert.equal(rank(L, "").length, L.length, "an empty query is a request for the whole list");
});
test("Make the product is found where a person names a product; make the verb stays a stop word", () => {
  const flows = { slug: "m--flows", name: "Flowly", tagline: "Visual automation", useWhen: [], alternativeTo: ["Zapier", "Make"], vertical: "agent-infrastructure", capabilities: ["adaptable"], effort: "config-only", effortRank: 0, operability: null };
  const M = [...L, flows];
  for (const q of ["Make alternative", "make", "alternative to Make", "replace make", "zapier or make alternative"]) assert.equal(rank(M, q)[0]?.slug, "m--flows", q);
  assert.deepEqual(rank(M, "what can I make"), []);
  assert.ok(!rank(M, "make a wiki for my notes").some(l => l.slug === "m--flows"), "the verb does not name the product");
  assert.ok(!rank(M, "make an alternative to notion").some(l => l.slug === "m--flows"), "nor does it when an alternative is what gets made");
  const pages = S.alternativesPages(rank(M, "Make alternative"), "Make alternative", [{ product: "Make", page: "alternatives/make.html" }]);
  assert.deepEqual(pages.map(p => p.product), ["Make"], "the compare link follows the same rule");
});
test("a short word in a product name does not cost it the whole-name match", () => {
  const F = [{ slug: "f--desk", name: "Frappe Helpdesk", tagline: "Tickets", useWhen: [], alternativeTo: [], vertical: "support-bookkeeping", capabilities: ["adaptable"], effort: "config-only", effortRank: 0 },
    { slug: "f--hr", name: "Frappe HR", tagline: "Leave and payroll", useWhen: [], alternativeTo: [], vertical: "smb-ops-crm", capabilities: ["adaptable"], effort: "config-only", effortRank: 0 }];
  assert.equal(rank(F, "Frappe HR")[0].slug, "f--hr");
});

// ---- stacks ----------------------------------------------------------------------------
const STACKS = [
  { slug: "barbershop", name: "Run a barbershop with your agent", page: "stacks/barbershop.html", markdown: "stacks/barbershop.md",
    roles: [{ job: "Bookings", listing: "alextselegidis--easyappointments", name: "Easy!Appointments", url: "apps/alextselegidis--easyappointments.html" }], handoffs: [] },
  { slug: "freelancer", name: "Run a freelance practice with your agent", page: "stacks/freelancer.html", markdown: "stacks/freelancer.md",
    roles: [{ job: "Invoices and payments", listing: "invoiceninja--invoiceninja", name: "Invoice Ninja", url: "apps/invoiceninja--invoiceninja.html" }], handoffs: [] },
];
test("a query that names a kind of business finds its stack", () => {
  const slugs = q => S.stacksFor(q, STACKS).map(s => s.slug);
  for (const q of ["barbershop software", "software for my barbershop", "apps for barbers", "Barbershops"]) assert.deepEqual(slugs(q), ["barbershop"], q);
  for (const q of ["run a freelance practice", "freelancer invoicing", "freelancing tools"]) assert.deepEqual(slugs(q), ["freelancer"], q);
});
test("a generic word in a stack's name does not find it", () => {
  for (const q of ["dental practice software", "online shop", "notes for my team", "run my business", "barb"]) assert.deepEqual(S.stacksFor(q, STACKS), [], q);
});
test("only a query that names a kind of business is worth fetching the stacks for", () => {
  for (const q of ["barbershop software", "freelancer invoicing", "hair salon booking"]) assert.equal(S.namesBusiness(q), true, q);
  for (const q of ["replace calendly", "open source notion", "invoice my clients", ""]) assert.equal(S.namesBusiness(q), false, q);
});
test("a stack comes back as its page, its Markdown twin and the listing for each job", () => {
  assert.deepEqual(S.stackOf(STACKS[0], "https://x"), { slug: "barbershop", name: "Run a barbershop with your agent", page: "https://x/stacks/barbershop.html", markdown: "https://x/stacks/barbershop.md",
    roles: [{ job: "Bookings", listing: "alextselegidis--easyappointments", name: "Easy!Appointments" }] });
});

test("with filters set, a stack marks each job whose listing falls outside them", () => {
  const st = S.stackOf(STACKS[0], "https://x", new Set(["other--slug"]));
  assert.deepEqual(st.roles, [{ job: "Bookings", listing: "alextselegidis--easyappointments", name: "Easy!Appointments", fits: false }]);
  assert.equal(S.stackOf(STACKS[0], "https://x", new Set(["alextselegidis--easyappointments"])).roles[0].fits, true);
  assert.match(S.stackLine(st), /Bookings: Easy!Appointments \(outside your filters\)/);
  assert.doesNotMatch(S.stackLine(S.stackOf(STACKS[0], "https://x")), /outside/, "no filters, no marks");
});

// The command run against a local copy of a site, recording what it fetched.
function site(files) {
  const seen = [];
  const s = http.createServer((req, res) => {
    const p = req.url.split("?")[0].slice(1); seen.push(p);
    if (!(p in files)) { res.writeHead(404); return res.end("no"); }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(files[p]));
  });
  return new Promise(resolve => s.listen(0, "127.0.0.1", () => resolve({ base: `http://127.0.0.1:${s.address().port}`, seen, close: () => s.close() })));
}
const here = path.dirname(fileURLToPath(import.meta.url));
const runCli = (base, ...a) => new Promise((resolve, reject) => execFile(process.execPath, [path.join(here, "search.mjs"), ...a, "--base", base], { timeout: 20000 }, (err, stdout, stderr) => err ? reject(new Error(stderr || err.message)) : resolve(stdout)));
test("the command prints the stack link for a business, even when no single listing matches", async () => {
  const s = await site({ "index/search.json": { count: L.length, listings: L.map(l => ({ ...l, url: `apps/${l.slug}.html` })) }, "index/stacks.json": { stacks: STACKS } });
  try {
    const out = await runCli(s.base, "barbershop software");
    assert.match(out, new RegExp(`${s.base}/stacks/barbershop\\.html`));
    assert.match(out, /Run a barbershop with your agent/);
    assert.match(out, /Bookings: Easy!Appointments/);
    const json = JSON.parse(await runCli(s.base, "barbershop software", "--json"));
    assert.deepEqual(json.stacks.map(x => x.page), [`${s.base}/stacks/barbershop.html`]);
    const before = s.seen.length;
    const plain = JSON.parse(await runCli(s.base, "quickbooks replacement", "--json"));
    assert.deepEqual(plain.stacks, []); assert.equal(plain.results[0].slug, "b--books");
    assert.ok(!s.seen.slice(before).includes("index/stacks.json"), "a query that names no business does not fetch the stacks");
  } finally { s.close(); }
});
test("the command still answers when the site has no stacks index", async () => {
  const s = await site({ "index/search.json": { count: L.length, listings: L.map(l => ({ ...l, url: `apps/${l.slug}.html` })) } });
  try {
    const json = JSON.parse(await runCli(s.base, "freelancer invoicing", "--json"));
    assert.deepEqual(json.stacks, []); assert.equal(json.results[0].slug, "b--books");
    assert.ok(s.seen.includes("index/stacks.json"), "it tried");
  } finally { s.close(); }
});

// ---- the regression set --------------------------------------------------------------------
// search.needs.json holds how people describe a need, with the listings that must be in the top three, and the
// product-name queries that must keep working. It runs against this checkout's index/search.json, with no network.
// The public mirror has no index, so the test skips there. A case marked pending is a known gap: it must still fail.
const NEEDS = JSON.parse(fs.readFileSync(path.join(here, "search.needs.json"), "utf8"));
const INDEX = path.join(here, "..", "..", "..", "index", "search.json");
export function scoreNeeds(cases, listings) {
  const out = { passed: [], failed: [] };
  for (const c of cases) {
    const r = rank(listings, c.q), top = r.slice(0, 3).map(x => x.slug);
    const ok = c.top3.length ? c.top3.every(alt => alt.split("|").some(s => top.includes(s))) : r.length === 0 && S.verticalFor(c.q) === c.vertical;
    (ok ? out.passed : out.failed).push({ q: c.q, top, want: c.top3, pending: c.pending });
  }
  return out;
}
test("plain-language needs find the right listing, and product names still do", { skip: !fs.existsSync(INDEX) && "no index/search.json in this checkout" }, () => {
  const listings = JSON.parse(fs.readFileSync(INDEX, "utf8")).listings.map(l => ({ ...l, effortRank: S.EFFORT_RANK[l.effort] }));
  for (const group of ["plain", "products"]) {
    const cases = NEEDS[group], r = scoreNeeds(cases, listings);
    console.log(`${group}: ${r.passed.length} of ${cases.length} pass${r.failed.some(f => f.pending) ? `, ${r.failed.filter(f => f.pending).length} pending` : ""}`);
    const unexpected = r.failed.filter(f => !f.pending), fixed = r.passed.filter(p => p.pending);
    assert.deepEqual(unexpected.map(f => `${f.q} -> ${f.top.join(", ") || "(none)"}; wanted ${f.want.join(" + ") || "none"}`), [], `${group} cases that fail`);
    assert.deepEqual(fixed.map(p => p.q), [], `${group} cases marked pending that now pass; remove the mark`);
  }
  assert.ok(NEEDS.plain.length >= 30 && NEEDS.plain.filter(c => !c.top3.length).length >= 5, "the set covers thirty needs and five that have no answer");
});

test("a plural of an -ing word matches the word: bookings, booking and book agree", () => {
  const P = [{ slug: "p--plural", name: "Slotly", tagline: "Appointments for clinics", useWhen: ["clients make bookings online"], alternativeTo: [], vertical: "scheduling-staffing", capabilities: ["adaptable"], effort: "config-only" }];
  for (const q of ["booking", "bookings"]) assert.equal(rank(P, q)[0]?.slug, "p--plural", q);
  assert.deepEqual(rank([{ ...P[0], useWhen: ["I keep my books in git"] }], "booking"), [], "booking is not the ledger word book");
});
test("the word system is a hint, not a subject: it finds no listing on its own and does not outrank the need", () => {
  const Y = [
    { slug: "d--desk", name: "Deskly", tagline: "Ticket system for clinics", useWhen: [], needs: ["open tickets from other systems"], alternativeTo: [], vertical: "support-bookkeeping", capabilities: ["adaptable"], effort: "config-only" },
    { slug: "h--hr", name: "Staffly", tagline: "Leave and room booking", useWhen: [], needs: ["HR system for a company", "book a room"], alternativeTo: [], vertical: "scheduling-staffing", capabilities: ["adaptable"], effort: "config-only" },
    { slug: "b--book", name: "Slotly", tagline: "Booking pages", useWhen: [], needs: ["take a booking"], alternativeTo: [], vertical: "scheduling-staffing", capabilities: ["adaptable"], effort: "config-only" },
  ];
  assert.deepEqual(rank(Y, "learning management system"), []);
  assert.deepEqual(rank(Y, "booking system").map(r => r.slug), rank(Y, "booking").map(r => r.slug));
  assert.equal(rank(Y, "booking system")[0].slug, "b--book");
  assert.deepEqual(rank(Y, "hr system").map(r => r.slug), ["h--hr"], "hr is two letters and still names a need");
});
test("needs score above the tagline and use-when lines and below the name and alternativeTo", () => {
  const N = [
    { slug: "t--tag", name: "Tagly", tagline: "Booking pages for clinics", useWhen: [], needs: [], alternativeTo: [], vertical: "scheduling-staffing", capabilities: ["adaptable"], effort: "config-only" },
    { slug: "n--need", name: "Needly", tagline: "Appointments for clinics", useWhen: [], needs: ["take bookings"], alternativeTo: [], vertical: "scheduling-staffing", capabilities: ["adaptable"], effort: "config-only" },
    { slug: "u--use", name: "Usely", tagline: "Appointments for clinics", useWhen: ["I take bookings by phone"], needs: [], alternativeTo: [], vertical: "scheduling-staffing", capabilities: ["adaptable"], effort: "config-only" },
    { slug: "a--alt", name: "Alty", tagline: "Appointments for clinics", useWhen: [], needs: [], alternativeTo: ["Booking"], vertical: "scheduling-staffing", capabilities: ["adaptable"], effort: "config-only" },
  ];
  assert.deepEqual(rank(N, "booking").map(l => l.slug), ["a--alt", "n--need", "t--tag", "u--use"]);
});

test("detail reads repo activity from listing.activity, so it keeps working when format version 3 drops the old fields", () => {
  const activity = { fetchedAt: "2026-12-09", lastActivity: "2026-12-08", active: true, repos: [{ url: "https://github.com/a/b", stars: 42, lastCommit: "2026-12-08" }] };
  const v3 = detailOf({ slug: "a--b", url: "apps/a--b.html", repos: [{ url: "https://github.com/a/b", license: "MIT" }], activity }, "https://x");
  assert.deepEqual(v3.repo, { url: "https://github.com/a/b", license: "MIT", stars: 42, lastCommit: "2026-12-08" });
  assert.equal(v3.lastActivity, "2026-12-08");
  assert.equal(v3.activityAsOf, "2026-12-09", "the figures say when they were read");
  const v2 = detailOf({ slug: "a--b", url: "apps/a--b.html", repos: [{ url: "https://github.com/a/b", license: "MIT", stars: 7, lastCommit: "2026-01-01" }], lastActivity: "2026-01-01", activityCheckedOn: "2026-02-01" }, "https://x");
  assert.equal(v2.repo.stars, 7, "an older deployment without activity still works");
  assert.equal(v2.lastActivity, "2026-01-01");
  assert.equal(v2.activityAsOf, "2026-02-01");
});

test("a listing with no repo dates its activity by when it was last checked, as the site does", () => {
  assert.equal(detailOf({ slug: "zoho-desk", url: "apps/zoho-desk.html", repos: [], activity: null, lastActivity: "2026-11-02", lastCheckedAt: "2026-11-09" }, "https://x").activityAsOf, "2026-11-09");
  assert.equal(detailOf({ slug: "a--b", url: "apps/a--b.html", repos: [{ url: "https://github.com/a/b" }], activity: null, lastCheckedAt: "2026-11-09" }, "https://x").activityAsOf, null, "a repo listing with no read figures has no date");
});

// ---- edit count and reach wording (build list PR 2) -------------------------------------------
const EDITS = [
  { slug: "e--many", name: "Many", tagline: "t", capabilities: ["adaptable", "operable"], effort: "config-only", editCount: 30, operability: "official", coverage: "partial", interfaceKind: "api", reachSummary: { reachable: 7, total: 10, method: "documented" }, url: "apps/e--many.html" },
  { slug: "e--none", name: "None", tagline: "t", capabilities: ["operable"], effort: null, editCount: null, operability: "native", coverage: "complete", interfaceKind: "mcp", reachSummary: { reachable: 2, total: 2, method: "documented" }, url: "apps/e--none.html" },
  { slug: "e--few", name: "Few", tagline: "t", capabilities: ["adaptable"], effort: "light-edit", editCount: 4, operability: null, url: "apps/e--few.html" },
];
test("the result line leads with the edit count and names how reach was read", () => {
  assert.equal(S.yoursWords(EDITS[0]), "30 edits · config only");
  assert.equal(S.yoursWords({ effort: "light-edit", editCount: 1 }), "1 edit · light edit");
  assert.equal(S.yoursWords(EDITS[1]), null);
  assert.equal(S.reachWords(EDITS[0].reachSummary), "7 of 10 jobs, from docs");
  assert.equal(S.reachWords(null), null);
  const out = line(EDITS[0], "https://x");
  assert.match(out, /yours: 30 edits · config only/);
  assert.match(out, /agent: official\/api, 7 of 10 jobs, from docs/);
  assert.doesNotMatch(out, /\d+ of \d+ jobs(?!, from docs)/);
});
test("sort by edits puts the fewest edits first and listings with nothing to edit last", () => {
  assert.deepEqual(S.sortResults(EDITS, "edits").map(l => l.slug), ["e--few", "e--many", "e--none"]);
  assert.deepEqual(S.sortResults(EDITS, "relevance").map(l => l.slug), EDITS.map(l => l.slug), "relevance keeps the ranked order");
  assert.throws(() => S.sortResults(EDITS, "stars"), /relevance, edits/);
});
test("the command takes --sort edits", async () => {
  const s = await site({ "index/search.json": { count: EDITS.length, listings: EDITS } });
  try {
    const json = JSON.parse(await runCli(s.base, "", "--adaptable", "--sort", "edits", "--json"));
    assert.deepEqual(json.results.map(r => r.slug), ["e--few", "e--many"]);
    assert.equal(json.results[1].yours, "30 edits · config only");
    assert.equal(json.results[1].reach, "7 of 10 jobs, from docs");
  } finally { s.close(); }
});

test("CLI_FLAGS lists every flag the command reads, and nothing it does not (build list PR F)", () => {
  const src = fs.readFileSync(new URL("./search.mjs", import.meta.url), "utf8");
  const read = new Set([...src.matchAll(/flag\("([a-z]+)"\)/g)].map(m => m[1]));
  assert.deepEqual(S.CLI_FLAGS.map(f => f.name).sort(), [...read].sort());
  for (const f of S.CLI_FLAGS) assert.ok(f.text && typeof f.takes === "string", f.name);
  assert.ok(S.CLI_FLAGS.find(f => f.name === "sort").takes.includes("edits"), "the sort values come from SORTS");
  for (const f of S.CLI_FLAGS) assert.ok(S.flagHelp().includes(`--${f.name}`), `--help lists --${f.name}`);
});
