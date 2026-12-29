// Practice questions in the browser. No build step: edit this file and reload the page.
//
//   index.html       the frame around every page
//   style.css        how it looks
//   rules.js         how a mock is put together, scoring, when a mistake returns
//   areas.json       the exam areas, their order and their weight in a mock
//   questions/*.json the questions, one file per area
//   app.js           this file: the pages and the buttons
//   theme.js         the light and dark switch
//
// Progress is kept in this browser only (localStorage). Nothing is sent anywhere.

import { REVIEW_DAYS, afterAnswer, dayString, divide, isRight, pickLeastSeen, score, shuffle }
  from "./rules.js";

const SETTINGS = {
  mockLengths: [70, 35, 20],          // choices on the Mock exam page, first one is standard
  mockMinutes: 90,                    // for the first length; a shorter mock gets less
  target: 80,                         // our own goal, not an official pass mark
  lengths: [10, 20, 40],              // choices on the Practice page
  // "Report a problem" opens a new issue here. Set to "" to hide the link.
  issues: "https://github.com/NookiDooki/nookidooki.github.io/issues/new",
};

const GROUPS = {
  "foundations": "Foundations",
  "storage-hypervisors": "Storage and hypervisors",
  "building-cloud": "Building the cloud",
  "tenants-limits": "Tenants and limits",
  "workloads": "Running workloads",
  "operations": "Operations",
  "extra": "Beyond the exam blueprint",
};

/* ---------------------------------------------------------------- saving -- */

const KEY = "practice-progress";
const EMPTY = {
  seen: {},        // question id -> a number that grows with every answer
  answers: {},     // question id -> was the latest answer right?
  mistakes: {},    // question id -> { days: right answers so far, due: suggested day }
  history: [],     // finished sessions: { mode, date, right, total }
  session: null,   // the session that is open, or the last one finished
};
let state = structuredClone(EMPTY);
let canSave = true;

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && typeof saved === "object") state = { ...structuredClone(EMPTY), ...saved };
  } catch { canSave = false; }
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); canSave = true; }
  catch { canSave = false; }
}

/* ------------------------------------------------------------- questions -- */

let areas = [];
const questions = {};    // id -> question
const problems = [];     // questions left out because something is wrong with them

function check(q) {
  const ids = Array.isArray(q.options) ? q.options.map((o) => o.id) : [];
  if (!q.id) return "a question without an id";
  if (questions[q.id]) return `${q.id}: this id is used twice`;
  if (!q.question || !q.explanation) return `${q.id}: question or explanation is missing`;
  if (ids.length < 2 || new Set(ids).size !== ids.length) return `${q.id}: check the options`;
  if (!Array.isArray(q.correct) || !q.correct.length || !q.correct.every((c) => ids.includes(c)))
    return `${q.id}: "correct" must name one of the options`;
  return "";
}

async function getJson(path) {
  const reply = await fetch(path);
  if (!reply.ok) throw new Error(`${path} could not be loaded (${reply.status})`);
  try { return await reply.json(); }
  catch (e) { throw new Error(`${path} is not valid JSON: ${e.message}`); }
}

async function loadQuestions() {
  areas = await getJson("areas.json");
  const files = await Promise.all(areas.map((a) => getJson(`questions/${a.file}`)));
  areas.forEach((area, i) => {
    area.questions = [];
    for (const q of files[i]) {
      const wrong = check(q);
      if (wrong) { problems.push(wrong); continue; }
      q.area = area.slug;
      questions[q.id] = q;
      area.questions.push(q);
    }
  });
}

const allMistakes = () => Object.keys(state.mistakes).filter((id) => questions[id])
  .sort((a, b) => state.mistakes[a].due < state.mistakes[b].due ? -1 : 1);
const dueMistakes = () => allMistakes().filter((id) => state.mistakes[id].due <= dayString());
const mockMinutes = (count) => Math.round(count * SETTINGS.mockMinutes / SETTINGS.mockLengths[0]);

/* -------------------------------------------------------------- sessions -- */

function startSession(mode, list, minutes = 0) {
  state.session = {
    mode,
    at: 0,
    done: false,
    ends: minutes ? Date.now() + minutes * 60 * 1000 : null,
    items: shuffle(list).map((q) => ({
      id: q.id,
      order: shuffle(q.options.map((o) => o.id)),
      picked: [],
      checked: false,      // practice: the explanation is open
      shown: false,        // practice: looked at the answer without answering
      flagged: false,
    })),
  };
  save();
  go("#/session");
}

function startMock(count, clock) {
  const inMock = areas.filter((a) => a.weight);
  const share = divide(inMock.map((a) => ({
    slug: a.slug, weight: a.weight, available: a.questions.length,
  })), count);
  startSession("mock", inMock.flatMap((a) => pickLeastSeen(a.questions, state.seen, share[a.slug] ?? 0)),
    clock ? mockMinutes(count) : 0);
}

function startPractice(slugs, count, order) {
  const pool = areas.filter((a) => slugs.includes(a.slug)).flatMap((a) => a.questions);
  startSession("practice", order === "new" ? pickLeastSeen(pool, state.seen, count) : shuffle(pool).slice(0, count));
}

// Remember one answer: when it was seen, if it was right, and the mistakes list.
function record(item) {
  const right = isRight(questions[item.id], item.picked);
  state.seen[item.id] = Math.max(0, ...Object.values(state.seen)) + 1;
  state.answers[item.id] = right;
  const entry = afterAnswer(state.mistakes[item.id], right);
  if (entry) state.mistakes[item.id] = entry;
  else delete state.mistakes[item.id];
}

// What counts for the score: everything except answers you only looked at.
const answered = (items) => items.filter((i) => !i.shown);

function finish() {
  const s = state.session;
  if (!s || s.done) return;
  // Practice records every answer when it is checked; a mock does it here.
  if (s.mode === "mock") s.items.filter((i) => i.picked.length).forEach(record);
  // In practice only what you opened counts, so stopping or skipping costs nothing.
  else s.items = s.items.filter((i) => i.checked);
  s.done = true;
  s.late = Boolean(s.ends) && Date.now() > s.ends;
  s.ends = null;
  if (s.items.length) {
    const { right, total } = score(answered(s.items), questions);
    if (total) state.history = [{ mode: s.mode, date: dayString(), right, total }, ...state.history].slice(0, 20);
  } else {
    state.session = null;
  }
  save();
  go(state.session ? "#/results" : "#/");
}

/* ------------------------------------------------------------------ html -- */

// html`...` escapes everything you put in ${}, except other html`...` parts.
class Safe { constructor(text) { this.text = text; } }
const escape = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const part = (v) => v instanceof Safe ? v.text
  : Array.isArray(v) ? v.map(part).join("")
  : v === false || v === null || v === undefined ? "" : escape(v);
const html = (strings, ...values) =>
  new Safe(strings.reduce((out, s, i) => out + part(values[i - 1]) + s));

const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const MODES = { practice: "Practice", mock: "Mock exam", review: "My mistakes" };
const letter = (i) => String.fromCharCode(65 + i);
const niceDate = (day) => new Date(`${day}T12:00`).toLocaleDateString("en-GB",
  { day: "numeric", month: "short", year: "numeric" });

/* ----------------------------------------------------------------- pages -- */

function openSession() {
  return state.session && !state.session.done ? state.session : null;
}

function resumeCard() {
  const s = openSession();
  if (!s) return "";
  const count = s.items.filter((i) => i.picked.length).length;
  return html`<section class="card notice">
    <h2>You have an open session</h2>
    <p>${MODES[s.mode]}, ${count} of ${s.items.length} answered.
      ${s.ends && (s.ends > Date.now() ? "The clock keeps running." : "Time is up, but you can still carry on.")}
      Starting something new replaces it.</p>
    <a class="btn primary" href="#/session">Continue</a>
  </section>`;
}

function homePage() {
  const all = Object.keys(questions).length;
  const seen = Object.keys(state.answers).filter((id) => questions[id]).length;
  const due = dueMistakes().length;
  const listed = allMistakes().length;
  return html`
    <section class="intro">
      <h1>Practise for the Apache CloudStack Certification by ShapeBlue</h1>
      <p>${all} questions with an explanation for every option. Free, no account, and your progress
        stays in this browser.</p>
      <p>${openSession()
        ? html`<a class="btn primary" href="#/session">Continue your session</a>`
        : html`<a class="btn primary" href="#/practice">Start practising</a>`}</p>
    </section>

    <div class="cards">
      <section class="card">
        <h2>Mock exam</h2>
        <p>${SETTINGS.mockLengths[0]} questions in ${SETTINGS.mockMinutes} minutes, or shorter, or without a clock.
          Answers come at the end.</p>
        <a class="btn" href="#/mock">Take a mock exam</a>
      </section>
      <section class="card">
        <h2>My mistakes</h2>
        <p>${listed ? `${plural(listed, "question")} on your list, ${due || "none"} planned for today. Practise them whenever you like.`
          : "What you get wrong is kept here, so you can practise it again whenever you like."}</p>
        <a class="btn" href="#/mistakes">Open my mistakes</a>
      </section>
    </div>

    <section class="card">
      <h2>Your progress</h2>
      <p>You have answered ${seen} of ${all} questions. The bars show how many your latest answer got right.</p>
      ${Object.entries(GROUPS).map(([group, name]) => html`
        <h3>${name}</h3>
        <ul class="topics">${areas.filter((a) => a.group === group).map(topicRow)}</ul>`)}
    </section>
    ${state.history.length > 0 && html`<section class="card">
      <h2>Latest sessions</h2>
      <ul class="plain">${state.history.slice(0, 5).map((h) => html`
        <li>${niceDate(h.date)}: ${MODES[h.mode]}, ${h.right} of ${h.total} right</li>`)}</ul>
    </section>`}`;
}

function topicRow(area) {
  const answered = area.questions.filter((q) => q.id in state.answers);
  const right = answered.filter((q) => state.answers[q.id]).length;
  return html`<li>
    <span id="t-${area.slug}">${area.name}</span>
    <span class="count">${answered.length ? `${right} of ${area.questions.length} right` : "Not started"}</span>
    <progress max="${area.questions.length}" value="${right}" aria-labelledby="t-${area.slug}"></progress>
  </li>`;
}

function practicePage() {
  return html`<h1>Practice</h1>
    <p>Pick what you want to work on. You see the explanation after every answer. You can also skip a question
      or look at the answer straight away.</p>
    ${resumeCard()}
    <form class="card" data-form="practice">
      <fieldset><legend>Areas</legend>
        <p><button type="button" class="link" data-do="all">Select all</button>
          <button type="button" class="link" data-do="none">Select none</button></p>
        ${Object.entries(GROUPS).map(([group, name]) => html`
          <h3>${name}</h3>
          <div class="picks">${areas.filter((a) => a.group === group).map((a) => html`
            <label><input type="checkbox" name="area" value="${a.slug}" ${group !== "extra" && "checked"}>
              <span>${a.name} <small>${a.questions.length}</small></span></label>`)}</div>`)}
      </fieldset>
      <fieldset><legend>How many questions</legend>
        <div class="picks short">${[...SETTINGS.lengths, "All"].map((n, i) => html`
          <label><input type="radio" name="count" value="${n}" ${i === 0 && "checked"}><span>${n}</span></label>`)}</div>
      </fieldset>
      <fieldset><legend>Which ones</legend>
        <div class="picks">
          <label><input type="radio" name="order" value="new" checked><span>New ones first</span></label>
          <label><input type="radio" name="order" value="random"><span>Any, at random</span></label></div>
      </fieldset>
      <p class="error" id="form-error" role="alert"></p>
      <button class="btn primary">Start practising</button>
    </form>`;
}

function mockPage() {
  return html`<h1>Mock exam</h1>
    <p>Questions spread over the exam areas, with more from the bigger ones. You see the answers when you hand it in.</p>
    ${resumeCard()}
    <form class="card" data-form="mock">
      <fieldset><legend>How many questions</legend>
        <div class="picks">${SETTINGS.mockLengths.map((n, i) => html`
          <label><input type="radio" name="count" value="${n}" ${i === 0 && "checked"}>
            <span>${n} <small>${mockMinutes(n)} minutes</small></span></label>`)}</div>
      </fieldset>
      <fieldset><legend>Clock</legend>
        <div class="picks">
          <label><input type="radio" name="clock" value="on" checked><span>With a clock</span></label>
          <label><input type="radio" name="clock" value="off"><span>Without a clock</span></label></div>
      </fieldset>
      <ul>
        <li>You can move between questions, change answers and flag the ones you doubt.</li>
        <li>The clock keeps running when you close the page. When time is up, you can hand in or carry on.</li>
        <li>An unanswered question counts as wrong. For "select 2" questions, both must be right.</li>
        <li>There is no pass or fail. ShapeBlue publishes no pass mark, so ${SETTINGS.target}% is only our own goal.</li>
      </ul>
      <button class="btn primary">Start the mock exam</button>
    </form>`;
}

function mistakesPage() {
  const all = allMistakes();
  const due = dueMistakes();
  const some = due.length > 0 && due.length < all.length;
  return html`<h1>My mistakes</h1>
    <p>Questions you get wrong are kept here. One leaves the list after ${REVIEW_DAYS.length} right answers,
      or when you take it off yourself.</p>
    ${resumeCard()}
    ${!all.length ? html`<section class="card"><h2>Your list is empty</h2>
        <p>Your mistakes from practice and mock exams show up here.</p>
        <a class="btn primary" href="#/practice">Start practising</a></section>`
      : html`<section class="card"><h2>${plural(all.length, "question")} on your list</h2>
        <p>${due.length ? `${due.length} planned for today.` : `None planned for today, the next is on ${niceDate(state.mistakes[all[0]].due)}.`}
          The plan repeats a question after ${REVIEW_DAYS.slice(0, -1).join(", ")} and ${REVIEW_DAYS.at(-1)} days,
          because spreading it out helps you remember. It is only a suggestion: practise whenever you like.</p>
        <div class="actions">
          ${some && html`<button class="btn primary" data-do="start-review" data-which="due">Practise today's ${due.length}</button>`}
          <button class="btn ${!some && "primary"}" data-do="start-review">Practise ${all.length === 1 ? "it" : `all ${all.length}`} now</button>
        </div></section>
      <section class="card"><h2>The list</h2>
        <ul class="plain rows">${all.map((id) => html`<li>
          <div>${questions[id].question}<br><small>${state.mistakes[id].days} of ${REVIEW_DAYS.length} right,
            planned for ${niceDate(state.mistakes[id].due)}</small></div>
          <button class="link" data-do="forget" data-id="${id}" aria-label="Take off: ${questions[id].question}">Take off</button></li>`)}</ul>
        <p class="stop"><button class="btn danger" data-do="forget-all">Empty the list</button></p>
      </section>`}`;
}

function sessionPage() {
  const s = openSession();
  if (!s) return html`<h1>No open session</h1><p><a class="btn primary" href="#/practice">Start practising</a></p>`;
  const item = s.items[s.at];
  const q = questions[item.id];
  const mock = s.mode === "mock";
  const last = s.at === s.items.length - 1;
  const open = s.items.filter((i) => !i.picked.length).length;
  return html`
    <div class="progressline">
      <p><strong>Question ${s.at + 1} of ${s.items.length}</strong> <span>${MODES[s.mode]}</span></p>
      ${mock && html`<p class="clock" id="clock" role="timer"></p>`}
    </div>
    <form class="card" data-form="answer">
      <h1 class="question" id="q">${q.question}</h1>
      ${optionList(q, item, item.checked, false)}
      ${!item.checked && html`<div class="actions">
        ${!mock && html`<button class="btn primary" ${!item.picked.length && "disabled"}>Check</button>
          <button type="button" class="btn" data-do="reveal">Show the answer</button>
          ${!last && html`<button type="button" class="btn" data-do="to" data-n="${s.at + 1}">Skip</button>`}`}
        ${s.at > 0 && html`<button type="button" class="btn" data-do="to" data-n="${s.at - 1}">Back</button>`}
        ${mock && !last && html`<button type="button" class="btn primary" data-do="to" data-n="${s.at + 1}">Next question</button>`}
        ${mock && html`<button type="button" class="link" data-do="flag" aria-pressed="${item.flagged}">
          ${item.flagged ? "Remove flag" : "Flag for later"}</button>`}
      </div>`}
    </form>
    ${item.checked && html`<section class="card explained">
      ${explanation(q, item)}
      ${state.mistakes[q.id] && html`<p class="source">On your mistakes list, ${state.mistakes[q.id].days} of ${REVIEW_DAYS.length} right.
        <button class="link" data-do="forget" data-id="${q.id}">Take it off</button></p>`}
      <div class="actions">
        ${last ? html`<button class="btn primary" data-do="finish">See results</button>`
          : html`<button class="btn primary" data-do="to" data-n="${s.at + 1}">Next question</button>`}
        ${s.at > 0 && html`<button class="btn" data-do="to" data-n="${s.at - 1}">Back</button>`}
        ${reportLink(q)}
      </div>
    </section>`}
    ${mock && html`<nav class="card" aria-label="Questions"><div class="pips">${s.items.map((it, i) => html`
      <button type="button" class="pip ${it.picked.length && "answered"} ${it.flagged && "flagged"}" data-do="to" data-n="${i}"
        ${i === s.at && html`aria-current="true"`}
        aria-label="Question ${i + 1}, ${it.picked.length ? "answered" : "open"}${it.flagged ? ", flagged" : ""}">${i + 1}</button>`)}
    </div></nav>`}
    <p class="stop"><button class="${mock ? "btn" : "link"}" data-do="${mock ? "hand-in" : "finish"}">
      ${mock ? "Hand in the exam" : "Stop here"}</button>
      ${mock && open > 0 && html`<span>${plural(open, "question")} still open.</span>`}</p>`;
}

// The options: to choose from, or afterwards with what was right and why.
function optionList(q, item, reveal, small) {
  const several = q.correct.length > 1;
  return html`<div class="options ${small && "small"}" role="${several ? "group" : "radiogroup"}" aria-label="Options">
    ${several && !reveal && html`<p>Select ${q.correct.length}.</p>`}
    ${item.order.map((id, i) => {
      const o = q.options.find((x) => x.id === id);
      if (!o) return "";
      const picked = item.picked.includes(id);
      if (!reveal) return html`<label class="option">
        <input type="${several ? "checkbox" : "radio"}" name="option" value="${id}" ${picked && "checked"}>
        <span class="letter" aria-hidden="true">${letter(i)}</span><span>${o.text}</span></label>`;
      const right = q.correct.includes(id);
      const verdict = right ? (picked ? "Your answer, right" : "Right answer") : picked ? "Your answer, wrong" : "";
      return html`<div class="option shown ${right ? "right" : picked && "wrong"}">
        <span class="letter" aria-hidden="true">${letter(i)}</span>
        <div><p>${o.text}</p>${verdict && html`<p class="verdict">${right ? "✓" : "✗"} ${verdict}</p>`}
          <p class="why">${sentence(o.why, o.text)}</p></div></div>`;
    })}</div>`;
}

// Why an option is right or wrong, as a sentence. Names like vTPM or firstfit keep
// their own spelling.
function sentence(text, option) {
  if (!text) return "";
  const first = text.split(" ")[0];
  const keep = !/^[a-z]+$/.test(first) || option.split(" ")[0] === first;
  return (keep ? text : text[0].toUpperCase() + text.slice(1)) + (/[.!?]$/.test(text) ? "" : ".");
}

function explanation(q, item) {
  const right = isRight(q, item.picked);
  return html`<h2 class="${item.shown ? "" : right ? "good" : "bad"}" id="verdict" tabindex="-1">
      ${item.shown ? "The answer" : right ? "✓ Correct" : "✗ Not quite"}</h2>
    ${explanationBody(q)}`;
}

function explanationBody(q) {
  return html`<p class="explain">${q.explanation}</p>
    ${q.quote && html`<blockquote>${q.quote}</blockquote>`}
    ${q.link && html`<p class="source">${q.quote ? "Source:" : "The explanation is our own. More on this topic:"}
      <a href="${q.link.url}" target="_blank" rel="noopener noreferrer">${q.link.title}</a></p>`}`;
}

function reportLink(q) {
  if (!SETTINGS.issues) return "";
  const url = `${SETTINGS.issues}?title=${encodeURIComponent(`Question ${q.id}`)}`;
  return html`<a class="link" href="${url}" target="_blank" rel="noopener noreferrer">Report a problem</a>`;
}

const toRetry = () => state.session.items.map((i) => ({ ...i, q: questions[i.id] }))
  .filter((i) => i.shown || !isRight(i.q, i.picked)).map((i) => i.q);

function resultsPage() {
  const s = state.session;
  if (!s || !s.done) return html`<h1>No results yet</h1><p><a class="btn primary" href="#/">Go to the start</a></p>`;
  const result = score(answered(s.items), questions);
  const again = toRetry().length;
  const shown = s.items.length - result.total;
  return html`<h1>${MODES[s.mode]}: results</h1>
    <section class="card">
      ${result.total > 0 && html`<p class="big">${result.percent}%</p>`}
      <p>${result.total > 0 && `${result.right} of ${plural(result.total, "question")} right.`}
        ${shown > 0 && `You looked at ${plural(shown, "answer")} without answering, which does not count.`}
        ${s.late && "Handed in after time was up."}
        ${s.mode === "mock" && `Our own goal is ${SETTINGS.target}%. ShapeBlue publishes no pass mark, so this is not a pass or fail.`}</p>
      <div class="actions">
        ${again > 0 && html`<button class="btn primary" data-do="retry">Retry ${again === 1 ? "the one" : `the ${again}`} you missed</button>`}
        <a class="btn ${!again && "primary"}" href="#/practice">Practise more</a>
        <a href="#/">Back to the start</a></div>
    </section>
    ${result.total > 0 && html`<section class="card"><h2>By area</h2>
      <ul class="topics">${areas.filter((a) => result.areas[a.slug]).map((a) => {
        const r = result.areas[a.slug];
        return html`<li><span id="r-${a.slug}">${a.name}</span><span class="count">${r.right} of ${r.total}</span>
          <progress max="${r.total}" value="${r.right}" aria-labelledby="r-${a.slug}"></progress></li>`;
      })}</ul></section>`}
    <section class="card"><h2>All questions</h2>
      ${s.items.map((item, i) => {
        const q = questions[item.id];
        const right = isRight(q, item.picked);
        return html`<details><summary><span class="${item.shown ? "" : right ? "good" : "bad"}">${item.shown ? "Shown" : right ? "✓ Right" : item.picked.length ? "✗ Wrong" : "✗ Open"}</span>
          ${i + 1}. ${q.question}</summary>
          ${optionList(q, item, true, true)}${explanationBody(q)}<p>${reportLink(q)}</p></details>`;
      })}</section>`;
}

function dataPage() {
  return html`<h1>Your data</h1>
    <p>Your progress is stored in this browser and nowhere else. Clearing your browser data removes it.
      To use another device, save it here and open it there.</p>
    <section class="card"><h2>Save or move your progress</h2>
      <div class="actions"><button class="btn" data-do="export">Save to a file</button>
        <label class="btn">Open a saved file<input type="file" accept="application/json,.json" id="import" class="sr-only"></label></div>
      <p class="error" id="form-error" role="alert"></p>
    </section>
    <section class="card"><h2>Start over</h2>
      <p>This removes your answers, mistakes and results from this browser. It cannot be undone.</p>
      <button class="btn danger" data-do="reset">Remove my progress</button>
    </section>`;
}

/* ------------------------------------------------------- showing a page -- */

const PAGES = {
  "": homePage, practice: practicePage, mock: mockPage, mistakes: mistakesPage,
  session: sessionPage, results: resultsPage, data: dataPage,
};
const main = document.getElementById("main");

function go(hash) {
  if (location.hash === hash) show();
  else location.hash = hash;
}

function show() {
  const name = location.hash.replace(/^#\/?/, "");
  const page = PAGES[name] ?? homePage;
  main.innerHTML = html`
    ${!canSave && html`<p class="card notice">This browser does not let the page save anything, so your progress
      is lost when you close it.</p>`}
    ${problems.length > 0 && html`<p class="card notice">Left out because something is wrong with them:
      ${problems.join("; ")}.</p>`}
    ${page()}`.text;
  for (const a of document.querySelectorAll(".topbar nav a")) {
    if (a.hash === `#/${name}`) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  tick();
}

function openPage() {
  show();
  scrollTo(0, 0);
  main.focus({ preventScroll: true });
}

function announce(text) { document.getElementById("announce").textContent = text; }

// The mock exam's clock. When time is up it says so and keeps counting; handing
// in stays the visitor's choice.
let toldTimeIsUp = false;
function tick() {
  const s = openSession();
  if (!s?.ends) return;
  const left = s.ends - Date.now();
  if (left > 0) toldTimeIsUp = false;
  else if (!toldTimeIsUp) { toldTimeIsUp = true; announce("Time is up. You can hand in or carry on."); }
  const clock = document.getElementById("clock");
  if (!clock) return;
  const total = Math.floor(Math.abs(left) / 1000);
  const time = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  clock.textContent = left > 0 ? `${time} left` : `Time is up, ${time} over`;
  clock.classList.toggle("bad", left < 5 * 60 * 1000);
}

/* --------------------------------------------------------------- buttons -- */

// Every button with data-do="name" runs the function with that name here.
const ACTIONS = {
  "all": () => document.querySelectorAll("[name=area]").forEach((box) => { box.checked = true; }),
  "none": () => document.querySelectorAll("[name=area]").forEach((box) => { box.checked = false; }),
  "start-review": (button) => {
    const ids = button.dataset.which === "due" ? dueMistakes() : allMistakes();
    if (mayReplace()) startSession("review", ids.map((id) => questions[id]));
  },
  "retry": () => startSession("practice", toRetry()),
  "reveal": () => {
    const item = state.session.items[state.session.at];
    Object.assign(item, { picked: [], checked: true, shown: true });
    showExplanation();
  },
  "forget": (button) => {
    delete state.mistakes[button.dataset.id];
    save(); show(); announce("Taken off your mistakes list.");
    main.focus({ preventScroll: true });
  },
  "forget-all": () => {
    if (!confirm("Take every question off your mistakes list?")) return;
    state.mistakes = {};
    save(); openPage(); announce("Your mistakes list is empty.");
  },
  "finish": finish,
  "hand-in": () => {
    const open = state.session.items.filter((i) => !i.picked.length).length;
    if (!open || confirm(`${plural(open, "question")} still open. Hand in anyway?`)) finish();
  },
  "to": (button) => {
    state.session.at = Number(button.dataset.n);
    save();
    openPage();
  },
  "flag": () => {
    const item = state.session.items[state.session.at];
    item.flagged = !item.flagged;
    save(); show();
    document.querySelector("[data-do=flag]").focus();
  },
  "export": () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: "application/json" }));
    link.download = "practice-progress.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  },
  "reset": () => {
    if (!confirm("Remove all your progress from this browser?")) return;
    state = structuredClone(EMPTY);
    save(); go("#/"); announce("Your progress is removed.");
  },
};

function mayReplace() {
  return !openSession() || confirm("This replaces your open session. Continue?");
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-do]");
  if (button) ACTIONS[button.dataset.do](button);
  if (event.target.closest(".skip")) { event.preventDefault(); main.focus(); }
});

document.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  if (form.dataset.form === "practice") {
    const data = new FormData(form);
    const slugs = data.getAll("area");
    if (!slugs.length) { document.getElementById("form-error").textContent = "Select at least one area."; return; }
    if (mayReplace()) {
      startPractice(slugs, data.get("count") === "All" ? Infinity : Number(data.get("count")), data.get("order"));
    }
  }
  if (form.dataset.form === "mock") {
    const data = new FormData(form);
    if (mayReplace()) startMock(Number(data.get("count")), data.get("clock") === "on");
  }
  if (form.dataset.form === "answer") checkAnswer();
});

function checkAnswer() {
  const s = openSession();
  const item = s?.items[s.at];
  if (!item || s.mode === "mock" || item.checked || !item.picked.length) return;
  item.checked = true;
  record(item);
  showExplanation();
}

function showExplanation() {
  save(); show();
  document.getElementById("verdict").focus({ preventScroll: true });
  document.querySelector(".explained").scrollIntoView({ block: "nearest" });
}

document.addEventListener("change", (event) => {
  if (event.target.name === "option") {
    const s = openSession();
    const item = s.items[s.at];
    item.picked = [...document.querySelectorAll("[name=option]:checked")].map((box) => box.value);
    save();
    const button = document.querySelector("[data-form=answer] .btn.primary:not([data-do])");
    if (button) button.disabled = !item.picked.length;
    document.querySelector(".pip[aria-current]")?.classList.toggle("answered", item.picked.length > 0);
  }
  if (event.target.id === "import") importFile(event.target.files[0]);
});

async function importFile(file) {
  if (!file) return;
  try {
    const saved = JSON.parse(await file.text());
    if (!saved || typeof saved.seen !== "object" || typeof saved.mistakes !== "object") throw new Error();
    state = { ...structuredClone(EMPTY), ...saved };
    dropMissing(); save(); go("#/"); announce("Your progress is loaded.");
  } catch {
    document.getElementById("form-error").textContent = "This is not a progress file saved from this page.";
  }
}

// A question may have been removed from the files since the session was saved.
function dropMissing() {
  const s = state.session;
  if (!s) return;
  s.items = (Array.isArray(s.items) ? s.items : [])
    .filter((i) => questions[i.id] && Array.isArray(i.picked) && Array.isArray(i.order));
  s.at = Math.min(s.at, s.items.length - 1);
  if (!s.items.length) state.session = null;
}

// Keys: A to F or 1 to 6 picks an option, Enter checks or goes on.
document.addEventListener("keydown", (event) => {
  if (location.hash !== "#/session" || event.ctrlKey || event.metaKey || event.altKey) return;
  const n = "abcdef".indexOf(event.key.toLowerCase()) + 1 || Number(event.key);
  const box = n >= 1 && document.querySelectorAll("[name=option]")[n - 1];
  if (box) { box.click(); box.focus(); return; }
  if (event.key === "Enter" && !event.target.closest("button, a, summary")) {
    event.preventDefault();
    document.querySelector("main .btn.primary:not(:disabled)")?.click();
  }
});

/* ----------------------------------------------------------------- start -- */

load();
try {
  await loadQuestions();
  dropMissing();
  addEventListener("hashchange", openPage);
  setInterval(tick, 1000);
  show();
} catch (error) {
  main.innerHTML = html`<h1>The questions could not be loaded</h1><p>${error.message}</p>
    <p>${location.protocol === "file:" ? "Open this page through a web server, not as a file."
      : "Reload the page to try again."}</p>`.text;
}
