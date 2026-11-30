/* JEEVortex — app logic.
   Demo mode: accounts, extra questions, payment requests and history live in this browser's
   local storage. Configure a real backend before launching a paid membership. */

const OWNER_EMAIL = "shekharpaulin0@gmail.com";
const PASS_MARKS = 4;
const NEG_MARKS = 1;

/* ---------- helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const read = (key, fallback) => {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
};
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const esc = (str) => String(str ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const letters = "ABCD";

/* ---------- state ---------- */
let questions = [];
let user = null;

const exam = {
  active: false,
  test: null,       // test definition
  list: [],         // questions in this attempt
  answers: {},      // question id -> option index
  marked: new Set(),
  visited: new Set(),
  index: 0,
  remaining: 0,
  total: 0,
  timerId: null,
  startedAt: 0,
};
let reviewFilter = "all";

/* ---------- test catalogue ---------- */
function bank() {
  return [...DEMO_QUESTIONS, ...read("customQuestions", [])];
}

function buildTest(def) {
  let list = questions.filter((q) => def.subject === "All" || q.subject === def.subject);
  if (def.chapters && def.chapters.length) list = list.filter((q) => def.chapters.includes(q.chapter));
  if (def.difficulty && def.difficulty.length) list = list.filter((q) => def.difficulty.includes(q.difficulty));
  if (def.take) list = list.slice(0, def.take);
  return list;
}

function renderTests() {
  const subject = $("#subjectFilter").value;
  const pattern = $("#patternFilter").value;
  const term = $("#searchTests").value.trim().toLowerCase();

  const cards = TEST_DEFS.map((def) => ({ def, list: buildTest(def) }))
    .filter(({ def }) => subject === "All" || def.subject === subject)
    .filter(({ def }) => pattern === "All" || def.pattern === pattern)
    .filter(({ def, list }) => {
      if (!term) return true;
      const hay = (def.title + " " + def.blurb + " " + def.subject + " " + (def.chapters || []).join(" ")).toLowerCase();
      return hay.includes(term) && list.length > 0;
    });

  $("#testGrid").innerHTML = cards.length
    ? cards.map(({ def, list }) => `
        <article class="test-card">
          <span class="tag">${esc(def.pattern)}</span>
          <h3>${esc(def.title)}</h3>
          <p>${esc(def.blurb)}</p>
          <div class="test-meta">
            <span>◷ ${def.minutes} min</span>
            <span>☷ ${list.length} question${list.length === 1 ? "" : "s"}</span>
            <span>+${PASS_MARKS} / −${NEG_MARKS}</span>
          </div>
          <button class="btn primary startTest" data-test="${esc(def.id)}">Start test →</button>
        </article>`).join("")
    : `<p class="muted">No tests match this filter yet.</p>`;

  $$(".startTest").forEach((btn) => {
    btn.onclick = () => startTest(btn.dataset.test);
  });
}

/* ---------- resources ---------- */
function allResources() {
  return [...RESOURCES, ...read("extraResources", [])];
}

function renderResources() {
  $("#resourceGrid").innerHTML = allResources().map((r, i) => `
    <article class="resource-card">
      <span class="resource-icon">${esc(r.icon || "📚")}</span>
      <h3>${esc(r.s)}: ${esc(r.c)}</h3>
      <p class="mind">${esc(r.mind || "")}</p>
      <button class="text-btn" data-resource="${i}">Open revision sheet →</button>
    </article>`).join("");

  $$("[data-resource]").forEach((btn) => {
    btn.onclick = () => showResource(Number(btn.dataset.resource));
  });
}

function showResource(i) {
  const all = allResources();
  const r = all[i];
  if (!r) return;
  modal(`
    <div class="eyebrow">CHAPTER REVISION</div>
    <h2>${esc(r.s)}: ${esc(r.c)}</h2>
    <p>${esc(r.note)}</p>
    <h3>Mind map</h3>
    <div class="admin-panel">${esc(r.mind || "")}</div>
    <p class="notice">These are concise revision prompts, not a substitute for the official syllabus or a textbook.</p>`);
}

/* ---------- modal ---------- */
function modal(html) {
  $("#modalContent").innerHTML = html;
  $("#modal").classList.remove("hidden");
}
function closeModal() {
  $("#modal").classList.add("hidden");
  $("#modalContent").innerHTML = "";
}

/* ---------- exam engine ---------- */
function startTest(defId) {
  const def = TEST_DEFS.find((t) => t.id === defId);
  if (!def) return;
  const list = def ? buildTest(def) : [];
  if (!list.length) return;

  exam.active = true;
  exam.test = def;
  exam.list = list;
  exam.answers = {};
  exam.marked = new Set();
  exam.visited = new Set();
  exam.index = 0;
  exam.total = def.minutes * 60;
  exam.remaining = exam.total;
  exam.startedAt = Date.now();

  // Scroll before locking the body: a hidden-overflow body cannot be scrolled afterwards.
  exam.returnScroll = window.scrollY;
  const root = document.documentElement;
  const smooth = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto"; // the stylesheet enables smooth scrolling, which the lock would cancel
  window.scrollTo(0, 0);
  root.style.scrollBehavior = smooth;
  $("#examView").classList.remove("hidden");
  document.body.style.overflow = "hidden";
  drawExam();
  tick();
  exam.timerId = setInterval(tick, 1000);
}

function tick() {
  exam.remaining = Math.max(0, exam.total - Math.round((Date.now() - exam.startedAt) / 1000));
  const clock = $("#examClock");
  if (clock) {
    clock.textContent = mmss(exam.remaining);
    clock.classList.toggle("warn", exam.remaining <= 300);
  }
  if (exam.remaining <= 0) submitTest(true);
}

function mmss(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function drawExam() {
  const q = exam.list[exam.index];
  if (!q) return;
  exam.visited.add(q.id);

  const answered = exam.answers[q.id] !== undefined;
  const marked = exam.marked.has(q.id);

  $("#examView").innerHTML = `
    <div class="exam-head">
      <div>
        <div class="exam-title">${esc(exam.test.title)}</div>
        <div class="exam-sub">${esc(exam.test.subject === "All" ? "Physics · Chemistry · Mathematics" : exam.test.subject)} · +${PASS_MARKS} for correct, −${NEG_MARKS} for wrong</div>
      </div>
      <div class="exam-clock" id="examClock">${mmss(exam.remaining)}</div>
      <button class="btn outline" id="submitTest">Submit test</button>
      <button class="btn ghost" id="exitExam">Exit</button>
    </div>
    <div class="exam-body">
      <div class="exam-grid">
        <section class="question-card">
          <div class="question-meta">
            <span class="chip">${esc(q.subject)}</span>
            <span>${esc(q.chapter)}${q.topic ? " · " + esc(q.topic) : ""}</span>
            <span>Question ${exam.index + 1} of ${exam.list.length}</span>
          </div>
          <p class="question-text">${esc(q.q)}</p>
          <div id="options">
            ${q.opts.map((opt, i) => `
              <button class="option ${exam.answers[q.id] === i ? "selected" : ""}" data-option="${i}">
                <span class="letter">${letters[i]}</span>
                <span>${esc(opt)}</span>
              </button>`).join("")}
          </div>
          <div class="question-actions">
            <button class="btn outline" id="clearResp" ${answered ? "" : "disabled"}>Clear response</button>
            <button class="btn outline" id="markNext">${marked ? "Unmark" : "Mark for review"}</button>
            <button class="btn outline" id="prevQ" ${exam.index === 0 ? "disabled" : ""}>← Previous</button>
            <button class="btn primary save-next" id="nextQ">${exam.index === exam.list.length - 1 ? "Save & review" : "Save & next →"}</button>
          </div>
        </section>
        <aside class="palette" id="palette">
          <button class="btn outline palette-toggle" id="paletteToggle">Question palette ▾</button>
          <div class="palette-body">
            <h3>Question palette</h3>
            ${paletteHTML()}
            <div class="legend">
              <span><i style="background:#e6f6ef;border-color:#9fdcc4"></i> Answered</span>
              <span><i style="background:#f0ebfb;border-color:#cabbf0"></i> Marked for review</span>
              <span><i style="background:#fdecea;border-color:#f2c4be"></i> Seen, not answered</span>
              <span><i></i> Not visited</span>
            </div>
          </div>
        </aside>
      </div>
    </div>`;

  $$("[data-option]").forEach((btn) => {
    btn.onclick = () => {
      exam.answers[q.id] = Number(btn.dataset.option);
      drawExam();
    };
  });
  $("#clearResp").onclick = () => {
    delete exam.answers[q.id];
    drawExam();
  };
  $("#markNext").onclick = () => {
    if (marked) exam.marked.delete(q.id);
    else exam.marked.add(q.id);
    nextQuestion();
  };
  $("#prevQ").onclick = () => { exam.index = Math.max(0, exam.index - 1); drawExam(); };
  $("#nextQ").onclick = () => {
    if (exam.index === exam.list.length - 1) confirmSubmit();
    else nextQuestion();
  };
  $("#exitExam").onclick = confirmExit;
  $("#submitTest").onclick = confirmSubmit;
  $("#paletteToggle").onclick = () => $("#palette").classList.toggle("collapsed");

  $$("[data-jump]").forEach((btn) => {
    btn.onclick = () => {
      exam.index = Number(btn.dataset.jump);
      drawExam();
      if (window.innerWidth <= 980) $("#palette").classList.add("collapsed");
      $(".question-card").scrollIntoView({ block: "start", behavior: "smooth" });
    };
  });

  const clock = $("#examClock");
  if (clock && exam.remaining <= 300) clock.classList.add("warn");
}

function paletteHTML() {
  const groups = {};
  exam.list.forEach((q, i) => {
    (groups[q.subject] = groups[q.subject] || []).push({ q, i });
  });
  return Object.entries(groups).map(([subject, items]) => `
    <div class="palette-group">
      <small>${esc(subject)}</small>
      <div class="palette-grid">
        ${items.map(({ q, i }) => {
          const answered = exam.answers[q.id] !== undefined;
          const marked = exam.marked.has(q.id);
          const seen = exam.visited.has(q.id);
          const cls = marked ? "marked" : answered ? "answered" : seen ? "visited" : "";
          return `<button data-jump="${i}" class="${cls} ${i === exam.index ? "current" : ""}">${i + 1}</button>`;
        }).join("")}
      </div>
    </div>`).join("");
}

function nextQuestion() {
  if (exam.index < exam.list.length - 1) {
    exam.index += 1;
    drawExam();
  } else {
    drawExam();
  }
}

function counts() {
  let answered = 0, marked = 0;
  exam.list.forEach((q) => {
    if (exam.answers[q.id] !== undefined) answered += 1;
    if (exam.marked.has(q.id)) marked += 1;
  });
  return { answered, marked, left: exam.list.length - answered };
}

function confirmSubmit() {
  const c = counts();
  if (!exam.active) return;
  modal(`
    <h2>Submit this test?</h2>
    <p>You have answered <b>${c.answered}</b> of ${exam.list.length} questions.
    ${c.left ? `<b>${c.left}</b> question${c.left === 1 ? "" : "s"} will be marked as not attempted.` : "Everything is answered."}</p>
    <p class="muted">The timer stops when you submit. You cannot change answers afterwards.</p>
    <div class="row-actions">
      <button class="btn outline" id="keepGoing">Keep working</button>
      <button class="btn primary" id="doSubmit">Submit test</button>
    </div>`);
  $("#keepGoing").onclick = closeModal;
  $("#doSubmit").onclick = () => { closeModal(); submitTest(false); };
}

function confirmExit() {
  modal(`
    <h2>Leave this test?</h2>
    <p>Your answers for this attempt will be discarded. The clock will stop.</p>
    <div class="row-actions">
      <button class="btn outline" id="stayIn">Stay in test</button>
      <button class="btn primary" id="leaveExam">Leave test</button>
    </div>`);
  $("#stayIn").onclick = closeModal;
  $("#leaveExam").onclick = () => {
    closeModal();
    endExam();
  };
}

function endExam() {
  exam.active = false;
  clearInterval(exam.timerId);
  exam.timerId = null;
  $("#examView").classList.add("hidden");
  $("#examView").innerHTML = "";
  document.body.style.overflow = "";
  window.scrollTo(0, exam.returnScroll || 0);
}

function submitTest(auto) {
  if (!exam.active) return;
  clearInterval(exam.timerId);
  exam.timerId = null;
  exam.remaining = auto ? 0 : Math.max(0, exam.total - Math.round((Date.now() - exam.startedAt) / 1000));

  const items = exam.list.map((q) => {
    const given = exam.answers[q.id];
    const status = given === undefined ? "skipped" : given === q.a ? "correct" : "wrong";
    return { q, given, status };
  });
  const correct = items.filter((i) => i.status === "correct").length;
  const wrong = items.filter((i) => i.status === "wrong").length;
  const skipped = items.length - correct - wrong;
  const score = correct * PASS_MARKS - wrong * NEG_MARKS;
  const max = items.length * PASS_MARKS;
  const attempted = correct + wrong;
  const accuracy = attempted ? Math.round((correct / attempted) * 100) : 0;
  const timeUsed = Math.max(0, exam.total - exam.remaining);

  const result = {
    title: exam.test.title,
    testId: exam.test.id,
    score, max, correct, wrong, skipped, accuracy, timeUsed,
    totalQuestions: items.length,
    date: new Date().toLocaleString(),
  };
  const history = read("history", []);
  history.unshift(result);
  save("history", history.slice(0, 25));

  reviewFilter = "all";
  renderResult(result, items);
}

function renderResult(result, items) {
  exam.active = false;
  document.body.style.overflow = "hidden";
  $("#examView").classList.remove("hidden");
  $("#examView").innerHTML = `
    <div class="exam-head">
      <div>
        <div class="exam-title">${esc(result.title)} — result</div>
        <div class="exam-sub">${esc(result.date)}</div>
      </div>
      <button class="btn primary" id="backHome" style="margin-left:auto">Back to site</button>
    </div>
    <div class="exam-body">
      <div class="result-wrap">
        <section class="result-head">
          <div class="eyebrow">TEST COMPLETED</div>
          <div class="result-score">${result.score} <span>/ ${result.max} marks</span></div>
          <p class="muted">${result.correct} correct · ${result.wrong} wrong · ${result.skipped} unattempted · time used ${mmss(result.timeUsed)}</p>
          <div class="metric-row">
            <div class="metric"><b>${result.accuracy}%</b><span>Accuracy</span></div>
            <div class="metric"><b>${result.correct}</b><span>Correct (+${PASS_MARKS})</span></div>
            <div class="metric"><b>${result.wrong}</b><span>Wrong (−${NEG_MARKS})</span></div>
            <div class="metric"><b>${result.skipped}</b><span>Not attempted</span></div>
          </div>
          <div class="score-actions">
            <button class="btn primary" id="retake">Retake test</button>
            <button class="btn outline" id="backHome2">Back to site</button>
          </div>
        </section>
        <section class="breakdown">
          <h3>Subject-wise breakdown</h3>
          ${subjectBreakdown(items)}
        </section>
        <section class="review">
          <h3>Question review</h3>
          <div class="review-tabs">
            ${[["all", `All (${items.length})`], ["correct", `Correct (${result.correct})`], ["wrong", `Wrong (${result.wrong})`], ["skipped", `Skipped (${result.skipped})`]]
              .map(([key, label]) => `<button data-filter="${key}" class="${reviewFilter === key ? "active" : ""}">${label}</button>`).join("")}
          </div>
          <div id="reviewList">${reviewHTML(items)}</div>
        </section>
      </div>
    </div>`;

  $("#backHome").onclick = $("#backHome2").onclick = endExam;
  $("#retake").onclick = () => { endExam(); startTest(result.testId); };
  $$("[data-filter]").forEach((btn) => {
    btn.onclick = () => {
      reviewFilter = btn.dataset.filter;
      $$("[data-filter]").forEach((b) => b.classList.toggle("active", b === btn));
      $("#reviewList").innerHTML = reviewHTML(items);
    };
  });
  $("#examView .exam-body").scrollTop = 0;
}

function subjectBreakdown(items) {
  const groups = {};
  items.forEach((item) => {
    const s = item.q.subject;
    groups[s] = groups[s] || { correct: 0, total: 0 };
    groups[s].total += 1;
    if (item.status === "correct") groups[s].correct += 1;
  });
  return Object.entries(groups).map(([subject, g]) => {
    const pct = Math.round((g.correct / g.total) * 100);
    return `<div class="bar-row">
      <span>${esc(subject)}</span>
      <span class="bar"><i style="width:${pct}%"></i></span>
      <span>${g.correct}/${g.total} · ${pct}%</span>
    </div>`;
  }).join("");
}

function reviewHTML(items) {
  const shown = items.filter((i) => reviewFilter === "all" || i.status === reviewFilter);
  if (!shown.length) return `<p class="muted">Nothing in this category.</p>`;
  return shown.map((item, i) => {
    const { q, given, status } = item;
    const badge = status === "correct" ? `<span class="badge ok">Correct</span>`
      : status === "wrong" ? `<span class="badge bad">Wrong</span>`
      : `<span class="badge skip">Skipped</span>`;
    return `<div class="review-item">
      <div class="q-head">${badge}<span><b>${esc(q.q)}</b></span></div>
      <p class="answer-line">Your answer: <b>${given === undefined ? "Not answered" : letters[given] + ". " + esc(q.opts[given])}</b><br>
      Correct answer: <b>${letters[q.a]}. ${esc(q.opts[q.a])}</b></p>
      <p class="explain">${esc(q.explain)}</p>
    </div>`;
  }).join("");
}

/* ---------- login (demo) ---------- */
function login() {
  modal(`
    <h2>Student login</h2>
    <p class="muted">Demo mode: this sign-in is stored only in this browser. It is not secure email authentication.</p>
    <label for="email">Email address</label>
    <input id="email" type="email" placeholder="you@example.com" autocomplete="email">
    <label for="studentName">Your name</label>
    <input id="studentName" type="text" placeholder="Your name" autocomplete="name">
    <div style="height:14px"></div>
    <button class="btn primary full" id="doLogin">Continue in demo mode</button>
    <p class="notice">The site owner account is configured as ${esc(OWNER_EMAIL)}. Real owner authentication must be handled by a server.</p>`);
  $("#doLogin").onclick = () => {
    const email = $("#email").value.trim();
    if (!email.includes("@")) { alert("Enter a valid email address."); return; }
    user = { email, name: $("#studentName").value.trim() || email.split("@")[0] };
    save("demoUser", user);
    closeModal();
    updateLogin();
  };
}

function updateLogin() {
  const stored = read("demoUser", null);
  const btn = $("#loginBtn");
  if (stored) {
    user = stored;
    btn.textContent = `${stored.name} · Logout`;
    btn.onclick = () => {
      localStorage.removeItem("demoUser");
      user = null;
      btn.textContent = "Login / Sign up";
      btn.onclick = login;
    };
  } else {
    btn.textContent = "Login / Sign up";
    btn.onclick = login;
  }
}

/* ---------- premium ---------- */
function premium() {
  const settings = read("siteSettings", {});
  const upi = settings.upi || "Add your UPI ID in admin settings";
  modal(`
    <h2>Request premium membership</h2>
    <p>Membership offer: <b>₹29 one-time</b></p>
    <div class="upi-box"><span>UPI ID</span><b>${esc(upi)}</b></div>
    <label for="utr">Payment UTR / transaction reference</label>
    <input id="utr" type="text" placeholder="e.g. 4312 8899 0021">
    <label for="receipt">Payment screenshot</label>
    <input id="receipt" type="file" accept="image/*">
    <div style="height:14px"></div>
    <button class="btn primary full" id="submitPremium">Submit request for owner review</button>
    <p class="notice">This demo keeps the request in this browser only. Never share your UPI PIN, OTP or banking password.</p>`);
  $("#submitPremium").onclick = () => {
    const utr = $("#utr").value.trim();
    const file = $("#receipt").files[0];
    if (!utr || !file) { alert("Please add the transaction reference and a screenshot."); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const requests = read("premiumRequests", []);
      requests.push({
        email: (user && user.email) || "guest",
        utr,
        receipt: reader.result,
        status: "Pending",
        date: new Date().toISOString(),
      });
      save("premiumRequests", requests);
      modal(`
        <div class="success">Request saved. It is pending owner review.</div>
        <p>On a live site the request would be stored server-side and matched against the bank statement before activation.</p>
        <button class="btn primary full" id="okPremium">Close</button>`);
      $("#okPremium").onclick = closeModal;
    };
    reader.readAsDataURL(file);
  };
}

/* ---------- admin (browser-local demo) ---------- */
function admin() {
  if (!user || user.email.toLowerCase() !== OWNER_EMAIL) {
    modal(`
      <h2>Admin access</h2>
      <p>Sign in with the configured owner email: <b>${esc(OWNER_EMAIL)}</b>.</p>
      <button class="btn primary" id="goLogin">Go to login</button>`);
    $("#goLogin").onclick = login;
    return;
  }
  adminPanel("overview");
}

function adminPanel(tab) {
  const requests = read("premiumRequests", []);
  const extra = read("extraResources", []);
  modal(`
    <div class="eyebrow">OWNER CONTROL CENTER</div>
    <h2>Admin dashboard</h2>
    <p class="muted">Demo controls, stored in this browser. Production permissions belong on a server.</p>
    <div class="admin-tabs">
      ${[["overview", "Overview"], ["questions", "Add questions"], ["notes", "Add notes"], ["payments", `Payments (${requests.length})`], ["settings", "Settings"]]
        .map(([key, label]) => `<button data-tab="${key}" class="${tab === key ? "active" : ""}">${label}</button>`).join("")}
    </div>
    <div id="adminBody">${adminBody(tab, requests, extra)}</div>`);

  $$("[data-tab]").forEach((btn) => { btn.onclick = () => adminPanel(btn.dataset.tab); });

  if (tab === "questions") {
    $("#addQ").onclick = () => {
      const opts = $("#aqo").value.split("\n").map((s) => s.trim()).filter(Boolean);
      const qText = $("#aqq").value.trim();
      const chapter = $("#aqc").value.trim();
      if (!qText || !chapter || opts.length !== 4) {
        alert("Add the chapter, the question and exactly four options (one per line).");
        return;
      }
      const custom = read("customQuestions", []);
      custom.push({
        id: Date.now(),
        subject: $("#aqs").value,
        chapter,
        topic: $("#aqt").value.trim() || "General",
        pattern: $("#aqp").value,
        difficulty: $("#aqd").value,
        q: qText,
        opts,
        a: letters.indexOf($("#aqa").value),
        explain: $("#aqe").value.trim() || "Explanation not added yet.",
      });
      save("customQuestions", custom);
      questions = bank();
      renderTests();
      modal(`<div class="success">Question saved to this browser's question bank.</div><button class="btn primary full" id="okQ">Close</button>`);
      $("#okQ").onclick = closeModal;
    };
    $("#exportQ").onclick = () => download("jeevortex-question-bank.json", JSON.stringify(bank(), null, 2));
    $("#importQ").onclick = () => $("#importFile").click();
    $("#importFile").onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const incoming = JSON.parse(reader.result);
          if (!Array.isArray(incoming)) throw new Error("Expected an array");
          const clean = incoming.filter((q) => q && q.q && Array.isArray(q.opts) && q.opts.length === 4 && typeof q.a === "number");
          const custom = read("customQuestions", []);
          const known = new Set(custom.map((q) => q.id));
          clean.forEach((q) => {
            if (!known.has(q.id)) { custom.push({ ...q, id: q.id || Date.now() + Math.random() }); known.add(q.id); }
          });
          save("customQuestions", custom);
          questions = bank();
          renderTests();
          alert(`${clean.length} question(s) imported.`);
        } catch (err) {
          alert("Could not read that file. Expected a JSON array of questions exported from this admin panel.");
        }
      };
      reader.readAsText(file);
    };
  }

  if (tab === "notes") {
    $("#addNote").onclick = () => {
      const chapter = $("#nc").value.trim();
      const note = $("#nn").value.trim();
      if (!chapter || !note) { alert("Add a chapter name and the notes."); return; }
      const list = read("extraResources", []);
      list.push({
        s: $("#ns").value,
        c: chapter,
        note,
        mind: $("#nm").value.trim() || "",
        icon: $("#ni").value.trim() || "📚",
      });
      save("extraResources", list);
      renderResources();
      modal(`<div class="success">Revision sheet added.</div><button class="btn primary full" id="okN">Close</button>`);
      $("#okN").onclick = closeModal;
    };
  }

  if (tab === "payments") {
    $$("[data-review]").forEach((btn) => {
      btn.onclick = () => {
        const list = read("premiumRequests", []);
        const item = list[Number(btn.dataset.review)];
        if (!item) return;
        if (btn.dataset.action === "approve") item.status = "Approved";
        else if (btn.dataset.action === "reject") item.status = "Rejected";
        else if (btn.dataset.action === "view") {
          modal(`<h2>Payment request</h2>
            <p><b>Email:</b> ${esc(item.email || "guest")}<br><b>UTR:</b> ${esc(item.utr)}<br><b>Submitted:</b> ${esc(new Date(item.date).toLocaleString())}</p>
            ${item.receipt ? `<img src="${item.receipt}" alt="Payment screenshot" style="width:100%;border-radius:12px;border:1px solid #e6ecf5">` : ""}
            <button class="btn primary full" id="okR">Close</button>`);
          $("#okR").onclick = () => adminPanel("payments");
          return;
        }
        save("premiumRequests", list);
        adminPanel("payments");
      };
    });
  }

  if (tab === "settings") {
    $("#saveSettings").onclick = () => {
      const upi = $("#upiInput").value.trim();
      save("siteSettings", { upi });
      $("#upiDisplay").textContent = upi || "Add your UPI ID in admin settings";
      modal(`<div class="success">UPI ID saved in this browser.</div><button class="btn primary full" id="okS">Close</button>`);
      $("#okS").onclick = closeModal;
    };
  }
}

function adminBody(tab, requests, extra) {
  if (tab === "overview") {
    return `<div class="admin-panel">
      <p><b>Questions loaded:</b> ${questions.length} (${read("customQuestions", []).length} added here)</p>
      <p><b>Premium requests:</b> ${requests.length}</p>
      <p><b>Revision sheets:</b> ${RESOURCES.length + extra.length}</p>
      <p><b>Tests available:</b> ${TEST_DEFS.length}</p>
      <p style="margin:0"><b>Attempts saved here:</b> ${read("history", []).length}</p>
      <div style="height:14px"></div>
      <button class="btn outline" id="exportAll">Export everything as JSON</button>
    </div>`;
  }
  if (tab === "questions") {
    return `
      <h3>Add a question</h3>
      <label>Subject</label>
      <select id="aqs"><option>Physics</option><option>Chemistry</option><option>Mathematics</option></select>
      <label>Chapter</label><input id="aqc" type="text" placeholder="e.g. Kinematics">
      <label>Topic</label><input id="aqt" type="text" placeholder="e.g. Projectile motion">
      <label>Pattern</label>
      <select id="aqp"><option>JEE Main</option><option>JEE Advanced</option></select>
      <label>Difficulty</label>
      <select id="aqd"><option>Foundation</option><option>Moderate</option><option>Advanced</option></select>
      <label>Question</label><textarea id="aqq"></textarea>
      <label>Options — one per line, exactly four</label>
      <textarea id="aqo" placeholder="Option A&#10;Option B&#10;Option C&#10;Option D"></textarea>
      <label>Correct option</label>
      <select id="aqa"><option>A</option><option>B</option><option>C</option><option>D</option></select>
      <label>Explanation</label><textarea id="aqe"></textarea>
      <div style="height:14px"></div>
      <button class="btn primary" id="addQ">Save question</button>
      <button class="btn outline" id="exportQ">Export JSON</button>
      <button class="btn outline" id="importQ">Import JSON</button>
      <input id="importFile" type="file" accept="application/json" style="display:none">`;
  }
  if (tab === "notes") {
    return `
      <h3>Add a revision sheet</h3>
      <label>Subject</label>
      <select id="ns"><option>Physics</option><option>Chemistry</option><option>Mathematics</option></select>
      <label>Chapter</label><input id="nc" type="text" placeholder="e.g. Thermodynamics">
      <label>Short notes</label><textarea id="nn"></textarea>
      <label>Mind map (arrow-separated)</label><input id="nm" type="text" placeholder="A → B → C">
      <label>Icon</label><input id="ni" type="text" placeholder="📘">
      <div style="height:14px"></div>
      <button class="btn primary" id="addNote">Save revision sheet</button>`;
  }
  if (tab === "payments") {
    if (!requests.length) return `<div class="admin-panel">No payment requests yet.</div>`;
    return requests.map((r, i) => `
      <div class="admin-panel" style="margin-bottom:10px">
        <p><b>${esc(r.email || "guest")}</b> · UTR ${esc(r.utr)}<br>
        <span class="muted">${esc(new Date(r.date).toLocaleString())} · ${esc(r.status)}</span></p>
        <div class="row-actions">
          <button class="btn outline" data-review="${i}" data-action="view">View receipt</button>
          <button class="btn primary" data-review="${i}" data-action="approve">Approve</button>
          <button class="btn ghost" data-review="${i}" data-action="reject">Reject</button>
        </div>
      </div>`).join("");
  }
  return `
    <h3>Site settings</h3>
    <label>UPI ID shown on the pricing card</label>
    <input id="upiInput" type="text" placeholder="name@bank" value="${esc((read("siteSettings", {}).upi) || "")}">
    <div style="height:14px"></div>
    <button class="btn primary" id="saveSettings">Save settings</button>
    <p class="notice" style="margin-top:16px">Only accept UPI payments to an account you control, and verify each reference before approving access.</p>`;
}

function download(name, content) {
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/* ---------- init ---------- */
function init() {
  questions = bank();
  $("#year").textContent = new Date().getFullYear();
  renderTests();
  renderResources();
  updateLogin();

  const settings = read("siteSettings", {});
  if (settings.upi) $("#upiDisplay").textContent = settings.upi;

  $("#subjectFilter").onchange = renderTests;
  $("#patternFilter").onchange = renderTests;
  $("#searchTests").oninput = renderTests;

  $("#closeModal").onclick = closeModal;
  $("#modal").onclick = (e) => { if (e.target.id === "modal") closeModal(); };

  $("#headerTest").onclick = $("#heroTest").onclick = $("#allTests").onclick = () => {
    $("#practice").scrollIntoView({ behavior: "smooth" });
  };

  $$(".subjectBtn").forEach((btn) => {
    btn.onclick = () => {
      $("#subjectFilter").value = btn.dataset.subject;
      renderTests();
      $("#testGrid").scrollIntoView({ behavior: "smooth", block: "start" });
    };
  });

  $("#premiumBtn").onclick = () => { if (!user) login(); else premium(); };

  $("#menuBtn").onclick = () => $("#nav").classList.toggle("open");
  $$("#nav a").forEach((a) => { a.onclick = () => $("#nav").classList.remove("open"); });
  $("#navLogin").onclick = () => { $("#nav").classList.remove("open"); login(); };
  $("#navAdmin").onclick = () => { $("#nav").classList.remove("open"); admin(); };

  const adminBtn = document.createElement("button");
  adminBtn.className = "btn ghost";
  adminBtn.textContent = "Admin";
  adminBtn.onclick = admin;
  $(".top-actions").append(adminBtn);

  // Admin export-all (delegated: the overview panel is rebuilt on each tab change)
  document.addEventListener("click", (e) => {
    if (e.target && e.target.id === "exportAll") {
      download("jeevortex-backup.json", JSON.stringify({
        questions: bank(),
        extraResources: read("extraResources", []),
        premiumRequests: read("premiumRequests", []),
        history: read("history", []),
        siteSettings: read("siteSettings", {}),
      }, null, 2));
    }
  });

  document.addEventListener("keydown", (e) => {
    if (!exam.active) return;
    if (e.key === "ArrowRight") { e.preventDefault(); exam.index = Math.min(exam.list.length - 1, exam.index + 1); drawExam(); }
    if (e.key === "ArrowLeft") { e.preventDefault(); exam.index = Math.max(0, exam.index - 1); drawExam(); }
    if (["1", "2", "3", "4"].includes(e.key)) {
      const q = exam.list[exam.index];
      exam.answers[q.id] = Number(e.key) - 1;
      drawExam();
    }
  });

  window.addEventListener("beforeunload", (e) => {
    if (exam.active) { e.preventDefault(); e.returnValue = ""; }
  });
}

init();
