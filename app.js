
const PROGRAM = (window.EDC_PROGRAM || []).map((w, index) => ({ ...w, index }));
const STORAGE_KEY = "edc-tracker-v1";
let deferredInstallPrompt = null;

const defaultState = {
  unit: "kg",
  bodyweight: "",
  currentWorkoutId: PROGRAM[0]?.id || null,
  logs: {},
  programStartedAt: new Date().toISOString(),
  ui: { tab: "home", progressSearch: "" }
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return clone(defaultState);
    const parsed = JSON.parse(raw);
    return {
      ...clone(defaultState),
      ...parsed,
      ui: { ...clone(defaultState.ui), ...(parsed.ui || {}) },
      logs: parsed.logs || {}
    };
  } catch {
    return clone(defaultState);
  }
}

let state = loadState();

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function slug(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function canonicalizeName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/goal.*$/gi, " ")
    .replace(/@.*$/g, " ")
    .replace(/\b\d+(\.\d+)?\s*(seconds?|second|minutes?|minute|reps?|rep|ft|foot|feet|lbs?|kg|kgs?)\b/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function humanDate(iso) {
  if (!iso) return "Not completed";
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function buildExerciseLog(ex) {
  const sets = [];
  const count = Math.max(1, Math.min(12, ex.defaultSets || 3));
  for (let i = 0; i < count; i += 1) {
    sets.push({ weight: "", reps: "", notes: "", done: false });
  }
  return { name: ex.name, sets };
}

function buildWorkoutLog(workout) {
  return {
    completedAt: null,
    sectionNotes: workout.sections.map(() => ""),
    sections: workout.sections.map(section => ({
      header: section.header,
      exercises: section.exercises.map(buildExerciseLog)
    }))
  };
}

function ensureWorkoutLog(workoutId) {
  const workout = PROGRAM.find(w => w.id === workoutId);
  if (!workout) return null;
  if (!state.logs[workoutId]) {
    state.logs[workoutId] = buildWorkoutLog(workout);
    saveState();
  }
  return state.logs[workoutId];
}

function getWorkoutById(id) {
  return PROGRAM.find(w => w.id === id);
}

function getSortedProgram() {
  return [...PROGRAM].sort((a, b) => a.index - b.index);
}

function getCompletedCount() {
  return Object.values(state.logs).filter(l => l?.completedAt).length;
}

function getNextWorkout() {
  const ordered = getSortedProgram();
  for (const workout of ordered) {
    const log = state.logs[workout.id];
    if (!log?.completedAt) return workout;
  }
  return ordered[ordered.length - 1] || null;
}

function gotoTab(tab) {
  state.ui.tab = tab;
  saveState();
  render();
}

function setCurrentWorkout(workoutId) {
  state.currentWorkoutId = workoutId;
  ensureWorkoutLog(workoutId);
  saveState();
}

function currentWorkout() {
  const next = getNextWorkout();
  const chosen = getWorkoutById(state.currentWorkoutId) || next || PROGRAM[0];
  if (chosen) {
    ensureWorkoutLog(chosen.id);
    state.currentWorkoutId = chosen.id;
  }
  return chosen;
}

function getWorkoutProgress(log) {
  if (!log) return 0;
  const allSets = [];
  for (const section of log.sections) {
    for (const exercise of section.exercises) {
      for (const set of exercise.sets) {
        allSets.push(set);
      }
    }
  }
  if (!allSets.length) return 0;
  const done = allSets.filter(s => s.done || s.weight || s.reps || s.notes).length;
  return Math.round((done / allSets.length) * 100);
}

function latestHistoryForExercise(currentWorkoutId, exerciseName) {
  const target = canonicalizeName(exerciseName);
  if (!target) return null;
  const currentIndex = getWorkoutById(currentWorkoutId)?.index ?? Infinity;
  let found = null;
  for (const workout of getSortedProgram()) {
    if (workout.index >= currentIndex) break;
    const log = state.logs[workout.id];
    if (!log) continue;
    for (const section of log.sections) {
      for (const exercise of section.exercises) {
        if (canonicalizeName(exercise.name) !== target) continue;
        const meaningfulSets = exercise.sets.filter(s => s.weight || s.reps || s.notes || s.done);
        if (meaningfulSets.length) {
          found = {
            workoutTitle: workout.title,
            sets: meaningfulSets.map(s => ({ ...s })),
            exerciseName: exercise.name
          };
        }
      }
    }
  }
  return found;
}

function copyPreviousSets(workoutId, sectionIndex, exerciseIndex) {
  const log = ensureWorkoutLog(workoutId);
  const exercise = log.sections[sectionIndex].exercises[exerciseIndex];
  const prev = latestHistoryForExercise(workoutId, exercise.name);
  if (!prev) {
    alert("No previous logged sets found for a matching exercise yet.");
    return;
  }
  exercise.sets = prev.sets.map(s => ({ ...s, done: false }));
  saveState();
  render();
}

function addSet(workoutId, sectionIndex, exerciseIndex) {
  const log = ensureWorkoutLog(workoutId);
  log.sections[sectionIndex].exercises[exerciseIndex].sets.push({ weight: "", reps: "", notes: "", done: false });
  saveState();
  render();
}

function removeSet(workoutId, sectionIndex, exerciseIndex) {
  const log = ensureWorkoutLog(workoutId);
  const sets = log.sections[sectionIndex].exercises[exerciseIndex].sets;
  if (sets.length > 1) sets.pop();
  saveState();
  render();
}

function addExercise(workoutId, sectionIndex) {
  const name = prompt("Exercise name");
  if (!name) return;
  const setCount = Number(prompt("How many sets?", "3")) || 3;
  const log = ensureWorkoutLog(workoutId);
  log.sections[sectionIndex].exercises.push({
    name,
    sets: Array.from({ length: Math.max(1, Math.min(20, setCount)) }, () => ({ weight: "", reps: "", notes: "", done: false }))
  });
  saveState();
  render();
}

function toggleComplete(workoutId) {
  const log = ensureWorkoutLog(workoutId);
  log.completedAt = log.completedAt ? null : new Date().toISOString();
  saveState();
  const next = getNextWorkout();
  if (log.completedAt && next && next.id !== workoutId) {
    state.currentWorkoutId = next.id;
    state.ui.tab = "next";
  }
  saveState();
  render();
}

function resetProgram() {
  const confirmed = confirm("Reset all saved progress for the entire program?");
  if (!confirmed) return;
  state.logs = {};
  state.currentWorkoutId = PROGRAM[0]?.id || null;
  state.programStartedAt = new Date().toISOString();
  saveState();
  render();
}

function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "edc-tracker-export.json";
  link.click();
  URL.revokeObjectURL(url);
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      state = {
        ...clone(defaultState),
        ...parsed,
        ui: { ...clone(defaultState.ui), ...(parsed.ui || {}) }
      };
      saveState();
      render();
      alert("Import complete.");
    } catch {
      alert("That file could not be imported.");
    }
  };
  reader.readAsText(file);
}

function collectExerciseEntries() {
  const entries = [];
  for (const workout of getSortedProgram()) {
    const log = state.logs[workout.id];
    if (!log) continue;
    for (let sIndex = 0; sIndex < log.sections.length; sIndex += 1) {
      const section = log.sections[sIndex];
      for (const exercise of section.exercises) {
        for (let setIndex = 0; setIndex < exercise.sets.length; setIndex += 1) {
          const set = exercise.sets[setIndex];
          if (!(set.weight || set.reps || set.notes || set.done)) continue;
          entries.push({
            workoutId: workout.id,
            workoutTitle: workout.title,
            week: workout.week,
            day: workout.day,
            exerciseName: exercise.name,
            canonical: canonicalizeName(exercise.name),
            setNumber: setIndex + 1,
            weight: set.weight,
            reps: set.reps,
            notes: set.notes,
            done: set.done,
            completedAt: log.completedAt || null
          });
        }
      }
    }
  }
  return entries;
}

function renderHome() {
  const next = getNextWorkout();
  const done = getCompletedCount();
  const pct = Math.round((done / Math.max(1, PROGRAM.length)) * 100);
  const active = currentWorkout();
  return `
    <div class="stack">
      <div class="card stack">
        <div class="row between wrap">
          <div>
            <div class="badge">Whole program loaded</div>
            <h2 style="margin:10px 0 6px">Every.Day.Carry Tracker</h2>
            <div class="muted">All 18 weeks are included, from Week 1 Day 1 through Week 18 Day 4.</div>
          </div>
          <button class="primary" data-action="goto-next">Open next workout</button>
        </div>
        <div class="grid-3">
          <div class="stat">
            <div class="stat-value">${done}/${PROGRAM.length}</div>
            <div class="stat-label">Workouts completed</div>
          </div>
          <div class="stat">
            <div class="stat-value">${pct}%</div>
            <div class="stat-label">Program progress</div>
          </div>
          <div class="stat">
            <div class="stat-value">${active ? `W${active.week} D${active.day}` : "-"}</div>
            <div class="stat-label">Current workout</div>
          </div>
        </div>
      </div>

      <div class="card stack">
        <div class="row between wrap">
          <strong>Next up</strong>
          ${next ? `<div class="badge">${escapeHtml(next.id)}</div>` : ""}
        </div>
        ${
          next
            ? `<div class="row between wrap">
                 <div>
                   <div style="font-size:1.15rem;font-weight:800">${escapeHtml(next.title)}</div>
                   <div class="muted small-text">Macro ${next.macro} · Meso ${next.meso}</div>
                 </div>
                 <button class="primary" data-action="open-workout" data-workout-id="${next.id}">Start</button>
               </div>`
            : `<div class="empty">No workout found.</div>`
        }
      </div>

      <div class="card stack">
        <strong>Your setup</strong>
        <div class="grid-2">
          <label class="stack small-text">
            <span class="muted">Bodyweight</span>
            <input id="bodyweight-input" value="${escapeHtml(state.bodyweight)}" placeholder="Optional" />
          </label>
          <label class="stack small-text">
            <span class="muted">Unit</span>
            <select id="unit-select">
              <option value="kg" ${state.unit === "kg" ? "selected" : ""}>kg</option>
              <option value="lb" ${state.unit === "lb" ? "selected" : ""}>lb</option>
            </select>
          </label>
        </div>
        <div class="notice">All progress is saved locally on this device. Export a backup before changing phones or clearing browser data.</div>
        <div class="row wrap">
          <button class="secondary" data-action="export">Export backup</button>
          <label class="secondary" style="display:inline-flex;align-items:center;padding:12px 14px;border-radius:14px;cursor:pointer">
            Import backup
            <input id="import-input" type="file" accept="application/json" style="display:none" />
          </label>
          <button class="ghost" id="install-btn" style="display:${deferredInstallPrompt ? "inline-flex" : "none"}">Install app</button>
          <button class="danger" data-action="reset">Reset all progress</button>
        </div>
      </div>
    </div>
  `;
}

function renderWorkoutSection(workout, workoutLog, section, sectionIndex) {
  const logSection = workoutLog.sections[sectionIndex];
  const badgeClass = section.intensity ? section.intensity.toLowerCase() : "";
  return `
    <div class="card section-card">
      <div class="section-head row between wrap">
        <div class="row wrap">
          <strong>${escapeHtml(section.header.replace(" Add Weight to Each Exercise Every Round you are able", ""))}</strong>
          ${section.intensity ? `<span class="badge ${badgeClass}">${section.intensity}</span>` : ""}
        </div>
        <button class="small ghost" data-action="add-exercise" data-workout-id="${workout.id}" data-section-index="${sectionIndex}">Add exercise</button>
      </div>
      <div class="section-body stack">
        <details>
          <summary class="row between"><span class="muted">Prescription</span><span class="muted small-text">tap to expand</span></summary>
          <div class="prescription">${escapeHtml(section.text)}</div>
        </details>

        ${logSection.exercises.map((exercise, exerciseIndex) => {
          const prev = latestHistoryForExercise(workout.id, exercise.name);
          return `
            <div class="exercise-card">
              <div class="stack">
                <div class="row between wrap">
                  <div style="flex:1 1 260px">
                    <div class="muted small-text">Exercise</div>
                    <input
                      data-field="exercise-name"
                      data-workout-id="${workout.id}"
                      data-section-index="${sectionIndex}"
                      data-exercise-index="${exerciseIndex}"
                      value="${escapeHtml(exercise.name)}"
                    />
                  </div>
                  <div class="row wrap">
                    ${prev ? `<span class="history-chip">Last: ${escapeHtml(prev.workoutTitle)}</span>` : ""}
                    <button class="small secondary" data-action="copy-previous" data-workout-id="${workout.id}" data-section-index="${sectionIndex}" data-exercise-index="${exerciseIndex}">Copy previous</button>
                    <button class="small ghost" data-action="add-set" data-workout-id="${workout.id}" data-section-index="${sectionIndex}" data-exercise-index="${exerciseIndex}">+ set</button>
                    <button class="small ghost" data-action="remove-set" data-workout-id="${workout.id}" data-section-index="${sectionIndex}" data-exercise-index="${exerciseIndex}">- set</button>
                  </div>
                </div>
                <div class="set-grid header">
                  <div>Set</div><div>Weight</div><div>Reps / dist</div><div>Notes</div><div>Done</div>
                </div>
                ${exercise.sets.map((set, setIndex) => `
                  <div class="set-grid">
                    <div class="set-num">${setIndex + 1}</div>
                    <input
                      placeholder="${escapeHtml(state.unit)}"
                      value="${escapeHtml(set.weight)}"
                      data-field="weight"
                      data-workout-id="${workout.id}"
                      data-section-index="${sectionIndex}"
                      data-exercise-index="${exerciseIndex}"
                      data-set-index="${setIndex}"
                    />
                    <input
                      placeholder="reps / ft / time"
                      value="${escapeHtml(set.reps)}"
                      data-field="reps"
                      data-workout-id="${workout.id}"
                      data-section-index="${sectionIndex}"
                      data-exercise-index="${exerciseIndex}"
                      data-set-index="${setIndex}"
                    />
                    <input
                      placeholder="notes"
                      value="${escapeHtml(set.notes)}"
                      data-field="notes"
                      data-workout-id="${workout.id}"
                      data-section-index="${sectionIndex}"
                      data-exercise-index="${exerciseIndex}"
                      data-set-index="${setIndex}"
                    />
                    <input
                      class="check"
                      type="checkbox"
                      ${set.done ? "checked" : ""}
                      data-field="done"
                      data-workout-id="${workout.id}"
                      data-section-index="${sectionIndex}"
                      data-exercise-index="${exerciseIndex}"
                      data-set-index="${setIndex}"
                    />
                  </div>
                `).join("")}
              </div>
            </div>
          `;
        }).join("")}

        <label class="stack small-text">
          <span class="muted">Section notes</span>
          <textarea
            data-field="section-note"
            data-workout-id="${workout.id}"
            data-section-index="${sectionIndex}"
            placeholder="How it felt, substitutions, rest, pain, wins..."
          >${escapeHtml(workoutLog.sectionNotes[sectionIndex] || "")}</textarea>
        </label>
      </div>
    </div>
  `;
}

function renderNextWorkout() {
  const workout = currentWorkout();
  if (!workout) return `<div class="empty">No workout found.</div>`;
  const workoutLog = ensureWorkoutLog(workout.id);
  const progress = getWorkoutProgress(workoutLog);
  const workoutIndex = workout.index;
  const prev = PROGRAM[workoutIndex - 1];
  const next = PROGRAM[workoutIndex + 1];
  return `
    <div class="stack">
      <div class="card stack">
        <div class="row between wrap">
          <div>
            <div class="badge">${escapeHtml(workout.id)}</div>
            <h2 style="margin:10px 0 6px">${escapeHtml(workout.title)}</h2>
            <div class="muted">Macro ${workout.macro} · Meso ${workout.meso} · Progress in this workout: ${progress}%</div>
          </div>
          <div class="row wrap">
            ${prev ? `<button class="ghost small" data-action="open-workout" data-workout-id="${prev.id}">Prev</button>` : ""}
            ${next ? `<button class="ghost small" data-action="open-workout" data-workout-id="${next.id}">Next</button>` : ""}
            <button class="${workoutLog.completedAt ? "ghost" : "primary"}" data-action="toggle-complete" data-workout-id="${workout.id}">
              ${workoutLog.completedAt ? "Mark incomplete" : "Complete workout"}
            </button>
          </div>
        </div>
        <div class="notice">Warm-up sets are intentionally not pre-logged. This tracker is focused on your working sets and your actual progression.</div>
        <div class="small-text muted">Completed: ${humanDate(workoutLog.completedAt)}</div>
      </div>
      ${workout.sections.map((section, sectionIndex) => renderWorkoutSection(workout, workoutLog, section, sectionIndex)).join("")}
      <div class="footer-space"></div>
    </div>
  `;
}

function renderProgram() {
  const weeks = {};
  for (const workout of getSortedProgram()) {
    if (!weeks[workout.week]) weeks[workout.week] = [];
    weeks[workout.week].push(workout);
  }
  return `
    <div class="stack">
      ${Object.entries(weeks).map(([week, items]) => `
        <div class="card stack">
          <div class="row between wrap">
            <strong>Week ${week}</strong>
            <span class="badge">${items.filter(w => state.logs[w.id]?.completedAt).length}/4 done</span>
          </div>
          <div class="week-list">
            ${items.map(workout => {
              const log = state.logs[workout.id];
              return `
                <button class="workout-pill ${log?.completedAt ? "done" : ""}" data-action="open-workout" data-workout-id="${workout.id}">
                  <div style="text-align:left">
                    <div style="font-weight:700">${escapeHtml(workout.title)}</div>
                    <div class="small-text muted">Macro ${workout.macro} · Meso ${workout.meso}</div>
                  </div>
                  <div class="small-text">${log?.completedAt ? "✓ done" : `${getWorkoutProgress(log)}%`}</div>
                </button>
              `;
            }).join("")}
          </div>
        </div>
      `).join("")}
    </div>
  `;
}

function renderProgress() {
  const entries = collectExerciseEntries();
  const query = state.ui.progressSearch.trim().toLowerCase();
  const filtered = query ? entries.filter(e => e.exerciseName.toLowerCase().includes(query)) : entries;
  const grouped = new Map();
  for (const entry of filtered) {
    const key = entry.canonical || entry.exerciseName.toLowerCase();
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(entry);
  }
  const groups = [...grouped.entries()]
    .map(([key, items]) => ({
      key,
      label: items[items.length - 1]?.exerciseName || key,
      items
    }))
    .sort((a, b) => b.items.length - a.items.length);

  return `
    <div class="stack">
      <div class="card stack">
        <strong>Exercise history</strong>
        <input class="search" id="progress-search" value="${escapeHtml(state.ui.progressSearch)}" placeholder="Search exercise names" />
        <div class="muted small-text">${filtered.length} logged set entries</div>
      </div>
      ${
        groups.length
          ? groups.slice(0, 40).map(group => `
              <div class="card stack">
                <div class="row between wrap">
                  <strong>${escapeHtml(group.label)}</strong>
                  <span class="badge">${group.items.length} logged sets</span>
                </div>
                <table class="table">
                  <thead>
                    <tr><th>Workout</th><th>Set</th><th>Weight</th><th>Reps / dist</th><th>Notes</th></tr>
                  </thead>
                  <tbody>
                    ${group.items.slice(-8).reverse().map(item => `
                      <tr>
                        <td>${escapeHtml(item.workoutTitle)}</td>
                        <td>${item.setNumber}</td>
                        <td>${escapeHtml(item.weight || "-")}</td>
                        <td>${escapeHtml(item.reps || "-")}</td>
                        <td>${escapeHtml(item.notes || "-")}</td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            `).join("")
          : `<div class="empty">Log some sets and your history will show up here.</div>`
      }
    </div>
  `;
}

function renderSettings() {
  return `
    <div class="stack">
      <div class="card stack">
        <strong>About this app</strong>
        <div class="muted">
          Simple offline-first tracker for the full Every.Day.Carry program. Everything is stored in your browser on this device.
        </div>
        <div class="notice">
          Best phone install path: host these files on any static site, open it on Android in Chrome, then use “Add to Home Screen”.
        </div>
      </div>
      <div class="card stack">
        <strong>Backups</strong>
        <div class="row wrap">
          <button class="secondary" data-action="export">Export backup</button>
          <label class="secondary" style="display:inline-flex;align-items:center;padding:12px 14px;border-radius:14px;cursor:pointer">
            Import backup
            <input id="import-input" type="file" accept="application/json" style="display:none" />
          </label>
        </div>
      </div>
      <div class="card stack">
        <strong>Danger zone</strong>
        <button class="danger" data-action="reset">Reset all progress</button>
      </div>
    </div>
  `;
}

function render() {
  const app = document.getElementById("app");
  const tab = state.ui.tab || "home";
  app.innerHTML = `
    <div class="app-shell">
      <div class="topbar">
        <div class="row between wrap">
          <div>
            <h1 class="title">EDC Tracker</h1>
            <div class="subtitle">Quick MVP workout tracker for your phone</div>
          </div>
          <div class="badge">${getCompletedCount()}/${PROGRAM.length}</div>
        </div>
      </div>
      ${
        tab === "home" ? renderHome()
        : tab === "next" ? renderNextWorkout()
        : tab === "program" ? renderProgram()
        : renderProgress()
      }
    </div>
    <div class="nav">
      <div class="nav-inner">
        <button class="nav-btn ${tab === "home" ? "active" : ""}" data-action="tab" data-tab="home">Home</button>
        <button class="nav-btn ${tab === "next" ? "active" : ""}" data-action="tab" data-tab="next">Next</button>
        <button class="nav-btn ${tab === "program" ? "active" : ""}" data-action="tab" data-tab="program">Program</button>
        <button class="nav-btn ${tab === "progress" ? "active" : ""}" data-action="tab" data-tab="progress">Progress</button>
      </div>
    </div>
  `;
  bindEvents();
}

function bindEvents() {
  document.querySelectorAll("[data-action]").forEach(el => {
    el.addEventListener("click", (event) => {
      const action = event.currentTarget.dataset.action;
      const workoutId = event.currentTarget.dataset.workoutId;
      const sectionIndex = Number(event.currentTarget.dataset.sectionIndex);
      const exerciseIndex = Number(event.currentTarget.dataset.exerciseIndex);

      if (action === "tab") gotoTab(event.currentTarget.dataset.tab);
      if (action === "goto-next") {
        const next = getNextWorkout();
        if (next) {
          setCurrentWorkout(next.id);
          gotoTab("next");
        }
      }
      if (action === "open-workout") {
        setCurrentWorkout(workoutId);
        gotoTab("next");
      }
      if (action === "toggle-complete") toggleComplete(workoutId);
      if (action === "add-exercise") addExercise(workoutId, sectionIndex);
      if (action === "add-set") addSet(workoutId, sectionIndex, exerciseIndex);
      if (action === "remove-set") removeSet(workoutId, sectionIndex, exerciseIndex);
      if (action === "copy-previous") copyPreviousSets(workoutId, sectionIndex, exerciseIndex);
      if (action === "export") exportData();
      if (action === "reset") resetProgram();
    });
  });

  document.querySelectorAll("input[data-field], textarea[data-field], select[data-field]").forEach(el => {
    el.addEventListener("input", handleFieldInput);
    el.addEventListener("change", handleFieldInput);
  });

  const bodyweightInput = document.getElementById("bodyweight-input");
  if (bodyweightInput) {
    bodyweightInput.addEventListener("input", e => {
      state.bodyweight = e.target.value;
      saveState();
    });
  }
  const unitSelect = document.getElementById("unit-select");
  if (unitSelect) {
    unitSelect.addEventListener("change", e => {
      state.unit = e.target.value;
      saveState();
      render();
    });
  }

  const progressSearch = document.getElementById("progress-search");
  if (progressSearch) {
    progressSearch.addEventListener("input", e => {
      state.ui.progressSearch = e.target.value;
      saveState();
      render();
    });
  }

  document.querySelectorAll("#import-input").forEach(input => {
    input.addEventListener("change", e => {
      const file = e.target.files?.[0];
      if (file) importData(file);
      e.target.value = "";
    });
  });

  const installBtn = document.getElementById("install-btn");
  if (installBtn) {
    installBtn.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      render();
    });
  }
}

function handleFieldInput(event) {
  const el = event.currentTarget;
  const field = el.dataset.field;
  const workoutId = el.dataset.workoutId;
  const sectionIndex = Number(el.dataset.sectionIndex);
  const exerciseIndex = Number(el.dataset.exerciseIndex);
  const setIndex = Number(el.dataset.setIndex);

  const log = ensureWorkoutLog(workoutId);
  if (!log) return;

  if (field === "exercise-name") {
    log.sections[sectionIndex].exercises[exerciseIndex].name = el.value;
  } else if (field === "section-note") {
    log.sectionNotes[sectionIndex] = el.value;
  } else {
    const set = log.sections[sectionIndex].exercises[exerciseIndex].sets[setIndex];
    if (field === "done") set.done = el.checked;
    else set[field] = el.value;
  }
  saveState();
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  render();
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

render();
