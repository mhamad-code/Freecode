/**
 * Five small, real starter sites. Every template is plain HTML/CSS (+ a few
 * lines of vanilla JS): no build step, no external assets, no network, so the
 * in-browser static preview can serve it immediately.
 */
export interface SiteTemplateDef {
  id: string;
  name: string;
  description: string;
  kind: 'landing' | 'dashboard' | 'store' | 'portfolio' | 'docs';
  accent: string;
  files: Record<string, string>;
}

const landing = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Aurora — Ship your side project</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header class="nav">
    <a class="brand" href="#top">aurora<span>.</span></a>
    <nav>
      <a href="#features">Features</a>
      <a href="#pricing">Pricing</a>
      <a class="cta" href="#start">Start free</a>
    </nav>
  </header>

  <main id="top">
    <section class="hero">
      <p class="eyebrow">For people who build after work</p>
      <h1>Ship the thing<br /><em>this weekend.</em></h1>
      <p class="lede">Aurora gives you a deploy pipeline, a database and a cron
        runner in one command. No YAML, no dashboards, no excuses.</p>
      <div class="actions">
        <a class="button" href="#start">Create a project</a>
        <a class="link" href="#features">See what is included →</a>
      </div>
      <pre class="snippet"><code>$ npx aurora init my-app
✔ database ready
✔ preview at my-app.aurora.dev</code></pre>
    </section>

    <section id="features" class="grid">
      <article><h2>One command</h2><p>Init, link and deploy from the terminal. The CLI stays out of your way.</p></article>
      <article><h2>Real previews</h2><p>Every push gets an isolated URL with its own database branch.</p></article>
      <article><h2>Honest limits</h2><p>You see the CPU, storage and request budget on one page, before you hit it.</p></article>
    </section>

    <section id="pricing" class="pricing">
      <div><h2>Hobby</h2><p class="price">$0</p><p>One project, one region, 100k requests.</p></div>
      <div class="featured"><h2>Maker</h2><p class="price">$9</p><p>Ten projects, three regions and daily backups.</p></div>
      <div><h2>Team</h2><p class="price">$29</p><p>Shared environments, audit log and on-call alerts.</p></div>
    </section>

    <section id="start" class="start">
      <h2>Your next project is one command away.</h2>
      <p>No credit card. No sales call.</p>
      <a class="button" href="#top">Get started</a>
    </section>
  </main>

  <footer><span>© 2026 Aurora Labs</span><span>Built with plain HTML and CSS.</span></footer>
</body>
</html>
`;

const landingCss = `:root {
  --ink: #14110f;
  --paper: #f7f3ec;
  --soft: #8a8178;
  --line: #e3dbcf;
  --accent: #b8451f;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  background: var(--paper);
  color: var(--ink);
  line-height: 1.55;
}
.nav {
  display: flex; align-items: center; justify-content: space-between;
  padding: 20px 32px; border-bottom: 1px solid var(--line);
}
.brand { font-weight: 700; font-size: 22px; letter-spacing: -0.02em; text-decoration: none; color: var(--ink); }
.brand span { color: var(--accent); }
nav { display: flex; align-items: center; gap: 22px; }
nav a { color: var(--soft); text-decoration: none; font-size: 15px; }
nav a:hover { color: var(--ink); }
.cta { border: 1px solid var(--ink); border-radius: 999px; padding: 7px 16px; color: var(--ink) !important; }
main { max-width: 940px; margin: 0 auto; padding: 0 32px; }
.hero { padding: 88px 0 64px; }
.eyebrow { text-transform: uppercase; letter-spacing: 0.14em; font-size: 11.5px; color: var(--accent); margin: 0 0 18px; }
h1 { font-size: clamp(44px, 7vw, 76px); line-height: 1.02; letter-spacing: -0.035em; margin: 0; font-weight: 650; }
h1 em { font-family: Georgia, "Times New Roman", serif; font-weight: 400; color: var(--accent); }
.lede { max-width: 520px; font-size: 18px; color: #4b443d; margin: 24px 0 0; }
.actions { display: flex; align-items: center; gap: 22px; margin-top: 30px; flex-wrap: wrap; }
.button {
  display: inline-block; background: var(--ink); color: var(--paper);
  text-decoration: none; padding: 13px 22px; border-radius: 8px; font-weight: 600;
}
.button:hover { background: var(--accent); }
.link { color: var(--ink); font-size: 15px; }
.snippet {
  margin-top: 48px; background: #1c1917; color: #e8e0d5; border-radius: 12px;
  padding: 18px 22px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13.5px; overflow-x: auto;
}
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1px; background: var(--line); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; }
.grid article { background: var(--paper); padding: 26px; }
.grid h2 { font-size: 18px; margin: 0 0 8px; }
.grid p { margin: 0; color: var(--soft); font-size: 14.5px; }
.pricing { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; margin: 64px 0; }
.pricing div { border: 1px solid var(--line); border-radius: 14px; padding: 26px; background: #fffdf9; }
.pricing .featured { border-color: var(--ink); box-shadow: 0 18px 40px rgba(20, 17, 15, 0.08); }
.pricing h2 { margin: 0; font-size: 15px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--soft); }
.price { font-size: 40px; font-weight: 650; margin: 8px 0; letter-spacing: -0.03em; }
.pricing p:last-child { color: var(--soft); font-size: 14px; margin: 0; }
.start { text-align: center; border-top: 1px solid var(--line); padding: 72px 0; }
.start h2 { font-size: clamp(28px, 4vw, 40px); margin: 0 0 8px; letter-spacing: -0.02em; }
.start p { color: var(--soft); margin: 0 0 26px; }
footer { display: flex; justify-content: space-between; padding: 26px 32px; border-top: 1px solid var(--line); color: var(--soft); font-size: 13px; flex-wrap: wrap; gap: 8px; }
`;

const dashboard = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Pulse — team dashboard</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <aside class="side">
    <div class="logo">pulse</div>
    <nav>
      <a class="on" href="#">Overview</a>
      <a href="#">Customers</a>
      <a href="#">Revenue</a>
      <a href="#">Alerts</a>
      <a href="#">Settings</a>
    </nav>
    <p class="tiny">Last sync 2 minutes ago</p>
  </aside>

  <main>
    <header>
      <div>
        <p class="eyebrow">December 2026</p>
        <h1>Good morning, team.</h1>
      </div>
      <button id="range" type="button">Last 30 days</button>
    </header>

    <section class="stats">
      <article><p>Monthly revenue</p><strong>$48,210</strong><span class="up">+12.4%</span></article>
      <article><p>Active customers</p><strong>1,284</strong><span class="up">+6.1%</span></article>
      <article><p>Churn</p><strong>1.8%</strong><span class="down">-0.3%</span></article>
      <article><p>Open tickets</p><strong>37</strong><span>8 urgent</span></article>
    </section>

    <section class="chart-card">
      <div class="chart-head"><h2>Revenue by week</h2><span>USD, thousands</span></div>
      <div class="bars" id="bars">
        <div style="--v: 42%"><span>8.1</span></div>
        <div style="--v: 55%"><span>10.4</span></div>
        <div style="--v: 48%"><span>9.2</span></div>
        <div style="--v: 68%"><span>12.8</span></div>
        <div style="--v: 62%"><span>11.7</span></div>
        <div style="--v: 81%"><span>15.3</span></div>
        <div style="--v: 74%"><span>14.0</span></div>
        <div style="--v: 92%"><span>17.4</span></div>
      </div>
    </section>

    <section class="split">
      <div class="table-card">
        <h2>Recent customers</h2>
        <table>
          <thead><tr><th>Name</th><th>Plan</th><th>Seats</th><th>MRR</th></tr></thead>
          <tbody>
            <tr><td>Northwind</td><td>Team</td><td>24</td><td>$580</td></tr>
            <tr><td>Kite Labs</td><td>Maker</td><td>6</td><td>$54</td></tr>
            <tr><td>Harbor Co</td><td>Team</td><td>18</td><td>$435</td></tr>
            <tr><td>Fieldnote</td><td>Hobby</td><td>2</td><td>$0</td></tr>
          </tbody>
        </table>
      </div>
      <div class="feed">
        <h2>Activity</h2>
        <ul>
          <li><b>Northwind</b> upgraded to Team <time>12m</time></li>
          <li><b>Kite Labs</b> added 2 seats <time>1h</time></li>
          <li><b>Harbor Co</b> paid invoice #2231 <time>3h</time></li>
          <li><b>Fieldnote</b> started a trial <time>5h</time></li>
        </ul>
      </div>
    </section>
  </main>
  <script src="app.js"></script>
</body>
</html>
`;

const dashboardCss = `:root {
  --bg: #0d1017;
  --panel: #151a24;
  --line: #232a38;
  --text: #e7ecf5;
  --muted: #8d97a9;
  --accent: #7dd3a0;
  --warn: #f2b36b;
}
* { box-sizing: border-box; }
body {
  margin: 0; display: flex; min-height: 100vh; background: var(--bg); color: var(--text);
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}
.side { width: 220px; padding: 26px 20px; border-right: 1px solid var(--line); display: flex; flex-direction: column; gap: 28px; }
.logo { font-weight: 700; letter-spacing: -0.02em; font-size: 20px; }
.logo::before { content: "◉ "; color: var(--accent); }
.side nav { display: flex; flex-direction: column; gap: 4px; }
.side a { color: var(--muted); text-decoration: none; padding: 9px 12px; border-radius: 8px; font-size: 14.5px; }
.side a:hover { background: var(--panel); color: var(--text); }
.side a.on { background: #1d2635; color: var(--text); }
.tiny { margin-top: auto; color: #5d6675; font-size: 11.5px; }
main { flex: 1; padding: 28px 34px 40px; min-width: 0; }
header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
.eyebrow { margin: 0 0 6px; color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.12em; }
h1 { margin: 0; font-size: 27px; letter-spacing: -0.02em; }
button {
  background: var(--panel); color: var(--text); border: 1px solid var(--line);
  padding: 9px 14px; border-radius: 8px; font-size: 13px; cursor: pointer;
}
button:hover { border-color: var(--accent); }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin: 24px 0; }
.stats article { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 16px 18px; }
.stats p { margin: 0; color: var(--muted); font-size: 12.5px; }
.stats strong { display: block; font-size: 27px; letter-spacing: -0.02em; margin: 6px 0 2px; }
.stats span { font-size: 12px; color: var(--muted); }
.stats .up { color: var(--accent); }
.stats .down { color: #f08a8a; }
.chart-card, .table-card, .feed { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 18px 20px; }
.chart-head { display: flex; justify-content: space-between; align-items: baseline; }
.chart-head h2, .table-card h2, .feed h2 { margin: 0; font-size: 15px; }
.chart-head span { color: var(--muted); font-size: 11.5px; }
.bars { display: flex; align-items: flex-end; gap: 10px; height: 190px; margin-top: 18px; }
.bars div {
  flex: 1; height: var(--v); background: linear-gradient(180deg, var(--accent), #2f6c53);
  border-radius: 5px 5px 2px 2px; position: relative; min-width: 12px;
}
.bars span { position: absolute; top: -19px; left: 50%; transform: translateX(-50%); font-size: 10.5px; color: var(--muted); }
.split { display: grid; grid-template-columns: 1.6fr 1fr; gap: 12px; margin-top: 12px; }
table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13.5px; }
th { text-align: left; color: var(--muted); font-weight: 500; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.07em; padding-bottom: 8px; }
td { padding: 9px 0; border-top: 1px solid var(--line); }
.feed ul { list-style: none; padding: 0; margin: 12px 0 0; display: flex; flex-direction: column; gap: 12px; font-size: 13.5px; color: #c3cbd8; }
.feed b { color: var(--text); font-weight: 600; }
.feed time { color: #5d6675; font-size: 11.5px; float: right; }
@media (max-width: 860px) {
  .side { display: none; }
  .split { grid-template-columns: 1fr; }
}
`;

const dashboardJs = `// The only behaviour: toggling the range label is real, not decorative.
const ranges = ['Last 7 days', 'Last 30 days', 'Last 90 days'];
const button = document.getElementById('range');
let index = 1;
button?.addEventListener('click', () => {
  index = (index + 1) % ranges.length;
  button.textContent = ranges[index];
});
`;

const store = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Lumen — everyday objects</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header>
    <a class="brand" href="#">lumen</a>
    <nav>
      <a href="#shop">Shop</a>
      <a href="#about">About</a>
      <a href="#shop">Journal</a>
    </nav>
    <button id="cart" type="button">Cart <span id="count">0</span></button>
  </header>

  <main>
    <section class="intro">
      <p class="eyebrow">Small batch · Made in Porto</p>
      <h1>Objects that<br />earn their place.</h1>
      <p>Three things we make ourselves, from materials we can name. No
        seasonal drops, no false scarcity.</p>
    </section>

    <section id="shop" class="products">
      <article>
        <div class="art art-lamp"><span></span></div>
        <h2>Arc lamp</h2>
        <p>Powder-coated steel, warm 2700K bulb.</p>
        <div class="buy"><strong>€120</strong><button data-add type="button">Add to cart</button></div>
      </article>
      <article>
        <div class="art art-cup"><span></span></div>
        <h2>Stoneware cup</h2>
        <p>Hand-thrown, 240 ml, dishwasher safe.</p>
        <div class="buy"><strong>€24</strong><button data-add type="button">Add to cart</button></div>
      </article>
      <article>
        <div class="art art-tray"><span></span></div>
        <h2>Oak tray</h2>
        <p>Solid oak, oiled, 32 × 22 cm.</p>
        <div class="buy"><strong>€46</strong><button data-add type="button">Add to cart</button></div>
      </article>
    </section>

    <section id="about" class="note">
      <h2>Made to be repaired</h2>
      <p>Every order ships with spare parts and a printed diagram. If something
        breaks, send us a photo and we post the piece — free, for ten years.</p>
    </section>
  </main>

  <footer><span>© 2026 Lumen Studio</span><span>hello@lumen.example</span></footer>
  <script src="app.js"></script>
</body>
</html>
`;

const storeCss = `:root {
  --paper: #fbf7f1;
  --ink: #22201d;
  --muted: #7b756c;
  --line: #e7dfd3;
  --accent: #a4552f;
  --panel: #f1e8db;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
header { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 22px 40px; border-bottom: 1px solid var(--line); }
.brand { font-family: Georgia, serif; font-size: 26px; color: var(--ink); text-decoration: none; letter-spacing: -0.01em; }
nav { display: flex; gap: 24px; }
nav a { color: var(--muted); text-decoration: none; font-size: 14.5px; }
nav a:hover { color: var(--ink); }
#cart { border: 1px solid var(--ink); background: transparent; border-radius: 999px; padding: 8px 16px; font-size: 13.5px; cursor: pointer; }
#count { background: var(--ink); color: var(--paper); border-radius: 999px; padding: 1px 7px; font-size: 11.5px; margin-left: 4px; }
main { max-width: 1060px; margin: 0 auto; padding: 0 40px 70px; }
.intro { padding: 70px 0 46px; }
.eyebrow { font-size: 11.5px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--accent); margin: 0 0 16px; }
h1 { font-family: Georgia, "Times New Roman", serif; font-weight: 400; font-size: clamp(40px, 6vw, 64px); line-height: 1.04; margin: 0; letter-spacing: -0.02em; }
.intro > p:last-child { max-width: 460px; color: var(--muted); font-size: 16px; margin-top: 20px; }
.products { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 20px; }
.products article { border: 1px solid var(--line); border-radius: 14px; padding: 14px 14px 18px; background: #fffdf9; }
.art { height: 210px; border-radius: 10px; background: var(--panel); display: grid; place-items: center; overflow: hidden; }
.art-lamp span { width: 4px; height: 130px; background: var(--accent); display: block; position: relative; }
.art-lamp span::after { content: ""; position: absolute; top: -2px; left: -34px; width: 72px; height: 42px; border-radius: 0 0 36px 36px; background: var(--accent); }
.art-cup span { width: 92px; height: 96px; border-radius: 8px 8px 34px 34px; background: #c9b8a2; display: block; box-shadow: inset 12px 0 rgba(255,255,255,.25); }
.art-cup span::after { content: ""; display: block; width: 34px; height: 46px; border: 9px solid #c9b8a2; border-left: 0; border-radius: 0 26px 26px 0; margin: 18px 0 0 84px; }
.art-tray span { width: 150px; height: 104px; border-radius: 10px; background: linear-gradient(140deg, #b9804f, #8c5c35); box-shadow: 0 10px 24px rgba(90, 60, 30, .2); display: block; }
.products h2 { font-size: 17px; margin: 14px 0 4px; }
.products p { color: var(--muted); font-size: 13.5px; margin: 0; min-height: 38px; }
.buy { display: flex; align-items: center; justify-content: space-between; margin-top: 12px; }
.buy strong { font-size: 16px; }
.buy button { background: var(--ink); color: var(--paper); border: 0; border-radius: 7px; padding: 9px 13px; font-size: 13px; cursor: pointer; }
.buy button:hover { background: var(--accent); }
.buy button[disabled] { background: #8d867c; cursor: default; }
.note { margin-top: 56px; border-top: 1px solid var(--line); padding-top: 32px; display: grid; grid-template-columns: 260px 1fr; gap: 24px; }
.note h2 { margin: 0; font-family: Georgia, serif; font-weight: 400; font-size: 26px; }
.note p { margin: 0; color: var(--muted); max-width: 520px; }
footer { display: flex; justify-content: space-between; padding: 24px 40px; border-top: 1px solid var(--line); color: var(--muted); font-size: 13px; flex-wrap: wrap; gap: 8px; }
@media (max-width: 720px) {
  header { padding: 18px 20px; }
  nav { display: none; }
  main { padding: 0 20px 50px; }
  .note { grid-template-columns: 1fr; }
}
`;

const storeJs = `// A real cart count, kept in sessionStorage so a reload keeps it.
const key = 'lumen.cart';
const count = document.getElementById('count');
let items = Number(sessionStorage.getItem(key) || '0');
const render = () => { if (count) count.textContent = String(items); };
render();
document.querySelectorAll('[data-add]').forEach((button) => {
  button.addEventListener('click', () => {
    items += 1;
    sessionStorage.setItem(key, String(items));
    button.textContent = 'Added ✓';
    button.disabled = true;
    render();
    setTimeout(() => {
      button.textContent = 'Add to cart';
      button.disabled = false;
    }, 1200);
  });
});
`;

const portfolio = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Noor Haddad — product designer</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main>
    <header>
      <p class="eyebrow">Product designer · Amman / remote</p>
      <h1>I design software<br />people can <em>finish</em> using.</h1>
      <p class="lede">Nine years of interfaces for fintech, logistics and public
        services. I work end to end: research, prototypes, the shipped thing.</p>
      <div class="contact">
        <a href="mailto:hello@example.com">hello@example.com</a>
        <a href="#work">Selected work ↓</a>
      </div>
    </header>

    <section id="work">
      <article class="case">
        <div class="meta"><span>2026</span><span>Fintech</span></div>
        <h2>Reconcile — month-end in four minutes</h2>
        <p>Replaced a 42-column spreadsheet with a review queue. Piloted with
          12 finance teams; month-end time dropped from two days to four minutes.</p>
        <ul><li>Research</li><li>Product design</li><li>Design system</li></ul>
      </article>
      <article class="case">
        <div class="meta"><span>2025</span><span>Logistics</span></div>
        <h2>Fleetboard — dispatch for 300 drivers</h2>
        <p>A map-first dispatch board that works on a five-year-old Android
          tablet in a warehouse with one bar of signal.</p>
        <ul><li>Field study</li><li>Prototyping</li><li>Handoff</li></ul>
      </article>
      <article class="case">
        <div class="meta"><span>2024</span><span>Public sector</span></div>
        <h2>Baladiya — permits without a queue</h2>
        <p>Arabic-first service design for 1.2M residents. Every form field was
          tested with someone who had never used the service before.</p>
        <ul><li>Service design</li><li>Content</li><li>Accessibility</li></ul>
      </article>
    </section>

    <footer>
      <div><h2>Currently</h2><p>Available for one project from February 2027.</p></div>
      <div><h2>Elsewhere</h2><p><a href="#">Read.cv</a> · <a href="#">GitHub</a> · <a href="#">Are.na</a></p></div>
    </footer>
  </main>
</body>
</html>
`;

const portfolioCss = `:root {
  --paper: #ffffff;
  --ink: #101010;
  --muted: #6f6f6f;
  --line: #e6e6e6;
  --accent: #1f5f4b;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 860px; margin: 0 auto; padding: 64px 32px 80px; }
.eyebrow { color: var(--accent); font-size: 11.5px; letter-spacing: 0.12em; text-transform: uppercase; margin: 0 0 22px; }
h1 { font-size: clamp(38px, 6vw, 62px); line-height: 1.04; letter-spacing: -0.035em; margin: 0; font-weight: 550; }
h1 em { font-family: Georgia, serif; font-weight: 400; color: var(--accent); }
.lede { max-width: 520px; color: #444; font-size: 17px; margin: 22px 0 0; }
.contact { display: flex; gap: 24px; margin-top: 26px; font-size: 14.5px; flex-wrap: wrap; }
.contact a { color: var(--ink); text-decoration: none; border-bottom: 1px solid var(--ink); padding-bottom: 2px; }
.contact a:last-child { border: 0; color: var(--muted); }
#work { margin-top: 76px; border-top: 1px solid var(--line); }
.case { padding: 30px 0; border-bottom: 1px solid var(--line); display: grid; grid-template-columns: 130px 1fr; gap: 26px; }
.meta { display: flex; flex-direction: column; gap: 4px; color: var(--muted); font-size: 12.5px; }
.case h2 { font-size: 22px; letter-spacing: -0.015em; margin: 0 0 8px; }
.case p { margin: 0; color: var(--muted); max-width: 560px; font-size: 14.5px; }
.case ul { display: flex; gap: 8px; list-style: none; padding: 0; margin: 14px 0 0; flex-wrap: wrap; }
.case li { border: 1px solid var(--line); border-radius: 999px; padding: 4px 11px; font-size: 11.5px; color: #555; }
footer { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 56px; }
footer h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.1em; color: var(--muted); margin: 0 0 6px; font-weight: 500; }
footer p { margin: 0; font-size: 14.5px; }
footer a { color: var(--ink); }
@media (max-width: 640px) {
  main { padding: 40px 22px 60px; }
  .case { grid-template-columns: 1fr; gap: 10px; }
  .meta { flex-direction: row; gap: 12px; }
  footer { grid-template-columns: 1fr; }
}
`;

const docs = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Slate — documentation</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <aside>
    <div class="brand">slate<span>docs</span></div>
    <label class="search"><input type="search" placeholder="Search the docs" id="q" /></label>
    <nav>
      <p>Getting started</p>
      <a href="#install" class="on">Install</a>
      <a href="#config">Configuration</a>
      <a href="#deploy">Deploy</a>
      <p>Guides</p>
      <a href="#install">Local preview</a>
      <a href="#config">Environments</a>
      <a href="#deploy">Custom domains</a>
    </nav>
  </aside>

  <main>
    <article>
      <p class="crumbs">Getting started / Install</p>
      <h1>Install Slate</h1>
      <p class="lede">Slate turns a folder of Markdown into a site with search,
        versioning and a real HTTP server. It needs Node 20 or newer.</p>

      <h2 id="install">1. Create a project</h2>
      <pre><code>npm create slate@latest my-docs
cd my-docs
npm run dev</code></pre>
      <p>The dev server prints a local URL. Edit <code>content/index.md</code>
        and the page reloads in place.</p>

      <h2 id="config">2. Configure</h2>
      <p>Every setting lives in <code>slate.config.ts</code>:</p>
      <pre><code>export default {
  title: 'My docs',
  sidebar: ['getting-started', 'guides'],
  search: { provider: 'local' },
};</code></pre>
      <div class="callout"><strong>Note</strong> The search index is built at
        build time. In development it is rebuilt on every save.</div>

      <h2 id="deploy">3. Deploy</h2>
      <p>Build once and serve the output with any static host:</p>
      <pre><code>npm run build
# output: dist/</code></pre>
      <p>Deep links work because the build writes one HTML file per route.</p>

      <nav class="pager">
        <a href="#install"><span>Previous</span>Introduction</a>
        <a href="#config"><span>Next</span>Configuration</a>
      </nav>
    </article>
  </main>
  <script src="app.js"></script>
</body>
</html>
`;

const docsCss = `:root {
  --bg: #fdfdfc;
  --panel: #f6f6f4;
  --ink: #1b1b19;
  --muted: #6d6d68;
  --line: #e5e5e0;
  --accent: #3457d5;
  --code: #f1f1ee;
}
* { box-sizing: border-box; }
body { margin: 0; display: flex; background: var(--bg); color: var(--ink); font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
aside { width: 262px; border-right: 1px solid var(--line); padding: 24px 18px; min-height: 100vh; background: var(--panel); flex: none; }
.brand { font-weight: 700; font-size: 17px; letter-spacing: -0.02em; margin-bottom: 18px; }
.brand span { color: var(--muted); font-weight: 400; }
.search input {
  width: 100%; height: 34px; border: 1px solid var(--line); border-radius: 7px;
  background: #fff; padding: 0 10px; font-size: 13px; outline: none;
}
.search input:focus { border-color: var(--accent); }
aside nav { margin-top: 20px; display: flex; flex-direction: column; gap: 1px; }
aside nav p { margin: 16px 8px 4px; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.1em; color: #9a9a94; }
aside nav a { color: #51514c; text-decoration: none; font-size: 13.5px; padding: 6px 9px; border-radius: 6px; }
aside nav a:hover { background: #ecece8; }
aside nav a.on { background: #e6ecfb; color: var(--accent); font-weight: 500; }
main { flex: 1; min-width: 0; padding: 40px 48px 70px; }
article { max-width: 660px; }
.crumbs { color: var(--muted); font-size: 12px; margin: 0 0 10px; }
h1 { font-size: 34px; letter-spacing: -0.03em; margin: 0 0 12px; }
.lede { color: #4c4c48; font-size: 16px; margin: 0 0 8px; }
h2 { font-size: 18px; margin: 34px 0 8px; letter-spacing: -0.01em; }
p { font-size: 14.5px; line-height: 1.65; color: #3d3d39; }
code { background: var(--code); border: 1px solid var(--line); border-radius: 4px; padding: 1px 5px; font-size: 12.5px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
pre { background: #1c1d21; color: #e6e7ea; border-radius: 10px; padding: 16px 18px; overflow-x: auto; font-size: 12.8px; }
pre code { background: transparent; border: 0; padding: 0; color: inherit; }
.callout { border-left: 3px solid var(--accent); background: #f0f4fd; padding: 12px 16px; border-radius: 0 8px 8px 0; font-size: 14px; color: #2d3f6b; margin: 14px 0; }
.callout strong { display: block; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 3px; }
.pager { display: flex; justify-content: space-between; gap: 14px; margin-top: 44px; border-top: 1px solid var(--line); padding-top: 20px; flex-wrap: wrap; }
.pager a { text-decoration: none; color: var(--ink); font-size: 14px; border: 1px solid var(--line); border-radius: 8px; padding: 9px 14px; }
.pager a:hover { border-color: var(--accent); color: var(--accent); }
.pager span { display: block; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); margin-bottom: 2px; }
mark { background: #fff2a8; }
@media (max-width: 780px) {
  aside { display: none; }
  main { padding: 28px 22px 60px; }
}
`;

const docsJs = `// Search filters the sidebar links; it never pretends to search the content.
const input = document.getElementById('q');
input?.addEventListener('input', () => {
  const query = input.value.trim().toLowerCase();
  document.querySelectorAll('aside nav a').forEach((link) => {
    const text = (link.textContent || '').toLowerCase();
    link.style.display = !query || text.includes(query) ? '' : 'none';
  });
});
`;

export const SITE_TEMPLATES: SiteTemplateDef[] = [
  {
    id: 'landing-aurora',
    name: 'Aurora landing page',
    description: 'Hero, feature grid, pricing and call to action for a developer product.',
    kind: 'landing',
    accent: '#b8451f',
    files: { 'index.html': landing, 'styles.css': landingCss },
  },
  {
    id: 'dashboard-pulse',
    name: 'Pulse dashboard',
    description: 'Dark analytics dashboard with stat cards, a CSS bar chart and a table.',
    kind: 'dashboard',
    accent: '#7dd3a0',
    files: { 'index.html': dashboard, 'styles.css': dashboardCss, 'app.js': dashboardJs },
  },
  {
    id: 'store-lumen',
    name: 'Lumen store',
    description: 'Static three-product shop with CSS product art and a working cart count.',
    kind: 'store',
    accent: '#a4552f',
    files: { 'index.html': store, 'styles.css': storeCss, 'app.js': storeJs },
  },
  {
    id: 'portfolio-atelier',
    name: 'Atelier portfolio',
    description: 'Editorial case-study list for a designer, with a compact about section.',
    kind: 'portfolio',
    accent: '#1f5f4b',
    files: { 'index.html': portfolio, 'styles.css': portfolioCss },
  },
  {
    id: 'docs-slate',
    name: 'Slate documentation',
    description: 'Sidebar docs layout with code blocks, a callout, pager and sidebar search.',
    kind: 'docs',
    accent: '#3457d5',
    files: { 'index.html': docs, 'styles.css': docsCss, 'app.js': docsJs },
  },
];

export function siteTemplate(id: string): SiteTemplateDef | undefined {
  return SITE_TEMPLATES.find((template) => template.id === id);
}
