'use strict';

const byId = id => document.getElementById(id);
const weeks = Object.keys(questionBank);
const questions = Object.fromEntries(weeks.flatMap(week =>
  questionBank[week].items.map(item => [item.id, { ...item, week }])));
const storageKey = 'medd521-weeks46-48-v2';
const historyFormat = 'medd521-question-history';

function initialState() {
  return {
    pool: 'unused',
    poolDefault: 'unused',
    counts: Object.fromEntries(weeks.map(week => [week, Number(week) <= 48 ? 10 : 0])),
    lectures: {},
    progress: {},
    flags: {},
    historyFilter: 'all',
    session: null,
    view: 'setup',
    theme: null
  };
}

function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    const defaults = initialState();
    const restored = { ...defaults, ...saved, counts: { ...defaults.counts, ...saved?.counts } };
    if (!saved?.poolDefault && restored.pool === 'all') restored.pool = defaults.pool;
    restored.progress = Object.fromEntries(Object.entries(restored.progress).filter(([id]) => questions[id]));
    if (restored.session?.ids.some(id => !questions[id])) restored.session = null;
    return restored;
  } catch {
    byId('storage-note').hidden = false;
    return initialState();
  }
}

let state = readState();

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    byId('storage-note').hidden = false;
  }
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function content(tag, text) {
  const element = node(tag);
  text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/).forEach((part, index) => {
    if (index % 2 === 0) element.append(part);
    else if (part.startsWith('**')) element.append(node('strong', part.slice(2, -2)));
    else element.append(node('em', part.slice(1, -1)));
  });
  return element;
}

function eligible(week) {
  return questionBank[week].items.filter(item => {
    if (state.lectures[week] && item.lecture !== state.lectures[week]) return false;
    const previous = state.progress[item.id];
    if (state.pool === 'unused') return !previous;
    if (state.pool === 'incorrect') return previous && !previous.correct;
    return true;
  });
}

function renderSetup() {
  byId('pool').value = state.pool;
  byId('weeks').replaceChildren(...weeks.map(week => {
    const section = questionBank[week];
    const block = node('div', null, 'week-block');
    const row = node('div', null, 'week-row');
    const label = node('label', `Week ${week} · ${section.title}`);
    label.htmlFor = `count-${week}`;
    const progress = node('small');
    label.append(progress);
    const input = node('input');
    input.type = 'number';
    input.id = label.htmlFor;
    input.min = 0;
    input.step = 1;
    function updateAvailability() {
      const available = eligible(week).length;
      const selected = state.lectures[week];
      const scope = section.items.filter(item => !selected || item.lecture === selected);
      const done = scope.filter(item => state.progress[item.id]).length;
      progress.textContent = `${done} of ${scope.length} done · ${available} available`;
      input.max = available;
      input.value = Math.min(state.counts[week] ?? 10, available);
      input.disabled = available === 0;
    }
    input.addEventListener('change', () => {
      if (input.validity.valid && input.value !== '') {
        state.counts[week] = input.valueAsNumber;
        save();
      }
    });
    updateAvailability();
    row.append(label, input);
    block.append(row);
    if (section.lectures) {
      const lecture = node('select');
      lecture.setAttribute('aria-label', `Lecture for week ${week}`);
      const choices = ['', ...section.lectures];
      for (const title of choices) {
        const option = node('option', title || 'All lectures');
        option.value = title;
        lecture.append(option);
      }
      lecture.value = state.lectures[week] || '';
      lecture.addEventListener('change', () => {
        state.lectures[week] = lecture.value;
        byId('build-error').hidden = true;
        updateAvailability();
        save();
      });
      block.append(lecture);
    }
    return block;
  }));
  const resume = byId('resume');
  resume.hidden = !state.session;
  if (state.session) resume.textContent = state.session.submitted ? 'Last results' : 'Resume quiz';
}

function showView(view) {
  state.view = view;
  byId('setup').hidden = view !== 'setup';
  byId('session').hidden = view !== 'quiz';
  byId('history').hidden = view !== 'history';
  byId('week-range').hidden = view !== 'setup';
  if (view === 'setup') renderSetup();
  else if (view === 'quiz') renderQuiz();
  else renderHistory();
  save();
}

function shuffle(items) {
  const shuffled = [...items];
  for (let end = shuffled.length - 1; end > 0; end--) {
    const index = Math.floor(Math.random() * (end + 1));
    [shuffled[end], shuffled[index]] = [shuffled[index], shuffled[end]];
  }
  return shuffled;
}

function flagButton(id, onChange) {
  const button = node('button', null, 'quiet question-tool');
  button.type = 'button';
  function update() {
    button.textContent = state.flags[id] ? 'Flagged' : 'Flag';
    button.setAttribute('aria-pressed', String(Boolean(state.flags[id])));
  }
  button.addEventListener('click', () => {
    if (state.flags[id]) delete state.flags[id];
    else state.flags[id] = true;
    update();
    save();
    if (onChange) onChange();
  });
  update();
  return button;
}

function renderQuestion(id, index, session) {
  const item = questions[id];
  const selected = session.answers[id];
  const review = session.submitted;
  const correct = selected === item.correct;
  const card = node('article', null, 'card');
  const fieldset = node('fieldset');
  const legend = content('legend', `${index + 1}. ${item.stem}`);
  const highlighted = session.highlights ??= {};
  const strikes = session.strikes ??= {};
  legend.classList.toggle('stem-highlight', Boolean(highlighted[id]));
  fieldset.append(legend);
  if (review) fieldset.append(node('p', item.lecture, 'week-tag'));
  item.choices.forEach((choice, choiceIndex) => {
    const label = node('label', null, 'choice');
    const radio = node('input');
    radio.type = 'radio';
    radio.name = id;
    radio.value = choiceIndex;
    radio.checked = selected === choiceIndex;
    let crossed = !review && Boolean(strikes[id]?.includes(choiceIndex));
    radio.disabled = review || crossed;
    radio.addEventListener('change', () => {
      session.answers[id] = choiceIndex;
      save();
    });
    if (review && choiceIndex === item.correct) label.classList.add('correct');
    if (review && radio.checked && !correct) label.classList.add('incorrect');
    label.append(radio, content('span', `${String.fromCharCode(65 + choiceIndex)}. ${choice}`));
    const row = node('div', null, 'choice-row');
    row.append(label);
    if (!review) {
      const strike = node('button', '×', 'quiet strike-tool');
      strike.type = 'button';
      strike.setAttribute('aria-label', `Cross out answer ${String.fromCharCode(65 + choiceIndex)}`);
      strike.title = 'Cross out or restore this answer';
      function updateStrike() {
        row.classList.toggle('crossed', crossed);
        strike.setAttribute('aria-pressed', String(crossed));
      }
      strike.addEventListener('click', () => {
        crossed = !crossed;
        radio.disabled = crossed;
        if (crossed) {
          (strikes[id] ??= []).push(choiceIndex);
          if (session.answers[id] === choiceIndex) {
            delete session.answers[id];
            radio.checked = false;
          }
        } else {
          strikes[id] = strikes[id].filter(choice => choice !== choiceIndex);
        }
        updateStrike();
        save();
      });
      updateStrike();
      row.append(strike);
    }
    fieldset.append(row);
  });
  card.append(fieldset);
  const tools = node('div', null, 'actions question-tools');
  tools.append(flagButton(id));
  if (!review) {
    const highlight = node('button', 'Highlight stem', 'quiet question-tool');
    highlight.type = 'button';
    highlight.setAttribute('aria-pressed', String(Boolean(highlighted[id])));
    highlight.addEventListener('click', () => {
      highlighted[id] = !highlighted[id];
      legend.classList.toggle('stem-highlight', highlighted[id]);
      highlight.setAttribute('aria-pressed', String(highlighted[id]));
      save();
    });
    tools.append(highlight);
  }
  card.append(tools);
  if (review) {
    const feedback = node('div', null, 'feedback');
    const status = selected === undefined ? 'Unanswered' : correct ? 'Correct' : 'Incorrect';
    feedback.append(
      node('h3', `${status} · Answer ${String.fromCharCode(65 + item.correct)}`),
      content('p', item.rationale),
      node('p', item.source)
    );
    card.append(feedback);
  }
  return card;
}

function renderReview(session) {
  const byWeek = new Map();
  session.ids.forEach((id, index) => {
    const { week, lecture, correct } = questions[id];
    if (!byWeek.has(week)) byWeek.set(week, { entries: [], lectures: new Map() });
    const group = byWeek.get(week);
    group.entries.push([id, index]);
    if (!group.lectures.has(lecture)) group.lectures.set(lecture, { correct: 0, missed: 0, skipped: 0 });
    const record = group.lectures.get(lecture);
    const answer = session.answers[id];
    if (answer === undefined) record.skipped++;
    else if (answer === correct) record.correct++;
    else record.missed++;
  });
  const overview = node('section', null, 'card lecture-review');
  overview.append(node('h2', 'Results by lecture'));
  const groups = weeks.filter(week => byWeek.has(week)).map(week => {
    const { entries, lectures } = byWeek.get(week);
    const title = `Week ${week} · ${questionBank[week].title}`;
    overview.append(node('h3', title));
    const list = node('ul');
    const ranked = [...lectures].sort(([,a], [,b]) =>
      b.missed - a.missed || b.skipped - a.skipped);
    for (const [lecture, record] of ranked) {
      const detail = [`${record.correct} correct`, `${record.missed} missed`];
      if (record.skipped) detail.push(`${record.skipped} unanswered`);
      const row = node('li');
      row.append(node('strong', lecture), node('span', detail.join(' · ')));
      list.append(row);
    }
    overview.append(list);
    const section = node('section', null, 'review-week');
    section.append(node('h2', title), ...entries.map(([id, index]) => renderQuestion(id, index, session)));
    return section;
  });
  return [overview, ...groups];
}

function renderQuiz() {
  const session = state.session;
  byId('session-title').textContent = session.submitted ? 'Quiz results' : 'Practice quiz';
  const summary = byId('summary');
  summary.hidden = !session.submitted;
  if (session.submitted) {
    const correct = session.ids.filter(id => session.answers[id] === questions[id].correct).length;
    const unanswered = session.ids.filter(id => session.answers[id] === undefined).length;
    summary.textContent = `${correct} of ${session.ids.length} correct` + (unanswered ? ` · ${unanswered} unanswered` : '');
  }
  const cards = session.submitted ? renderReview(session) :
    session.ids.map((id, index) => renderQuestion(id, index, session));
  byId('items').replaceChildren(...cards);
  byId('submit-quiz').hidden = session.submitted;
}

function renderHistory() {
  const filter = state.historyFilter;
  byId('history-filter').value = filter;
  const ids = filter === 'flagged' ? Object.keys(state.flags) : Object.keys(state.progress);
  const entries = ids.map(id => [id, state.progress[id]])
    .filter(([, record]) => filter === 'flagged' || filter === 'all' || record.correct === (filter === 'correct'))
    .sort(([, a], [, b]) => (b?.answeredAt ?? 0) - (a?.answeredAt ?? 0));
  const count = byId('history-count');
  count.textContent = entries.length === 1 ? '1 question' : `${entries.length} questions`;
  if (!entries.length) {
    byId('history-items').replaceChildren(node('p', 'No questions match this filter.', 'card'));
    return;
  }
  byId('history-items').replaceChildren(...entries.map(([id, record]) => {
    const item = questions[id];
    const card = node('details', null, 'card history-item');
    const summary = node('summary');
    const label = record ? (record.correct ? 'Correct' : 'Incorrect') : 'Unanswered';
    const status = node('span', label, record && (record.correct ? 'right-text' : 'wrong-text'));
    summary.append(status, content('span', item.stem));
    card.append(summary, node('p', `Week ${item.week} · ${item.lecture}`, 'week-tag'));
    const answer = record?.answer ?? (record?.correct ? item.correct : undefined);
    if (answer !== undefined) card.append(content('p', `**Your answer** · ${item.choices[answer]}`));
    card.append(
      content('p', `**Correct answer** · ${item.choices[item.correct]}`),
      content('p', item.rationale),
      node('p', item.source, 'week-tag'),
      flagButton(id, filter === 'flagged' ? renderHistory : undefined)
    );
    return card;
  }));
}

function exportHistory() {
  const backup = { format: historyFormat, version: 1, progress: state.progress, flags: Object.keys(state.flags) };
  const file = new Blob([JSON.stringify(backup, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const link = node('a');
  link.href = url;
  link.download = 'medd521-history.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseHistory(text) {
  const backup = JSON.parse(text);
  if (backup?.format !== historyFormat || backup.version !== 1 ||
      !backup.progress || typeof backup.progress !== 'object' || Array.isArray(backup.progress)) {
    throw new Error('Unsupported history format');
  }
  const entries = Object.entries(backup.progress);
  for (const [id, record] of entries) {
    const item = Object.hasOwn(questions, id) ? questions[id] : undefined;
    if (!item || !record || typeof record.correct !== 'boolean' ||
        (record.answer !== undefined && (!Number.isInteger(record.answer) ||
          record.answer < 0 || record.answer >= item.choices.length ||
          record.correct !== (record.answer === item.correct))) ||
        (record.answeredAt !== undefined && (!Number.isSafeInteger(record.answeredAt) || record.answeredAt < 0))) {
      throw new Error('Invalid question history');
    }
  }
  const flags = backup.flags ?? [];
  if (!Array.isArray(flags) || flags.some(id => typeof id !== 'string' || !Object.hasOwn(questions, id))) {
    throw new Error('Invalid flagged questions');
  }
  return { entries, flags };
}

async function importHistory(file) {
  const status = byId('history-transfer-status');
  try {
    const { entries, flags } = parseHistory(await file.text());
    let imported = 0;
    for (const [id, record] of entries) {
      const existing = state.progress[id];
      if (existing && (existing.answeredAt ?? 0) >= (record.answeredAt ?? 0)) continue;
      const { correct, answer, answeredAt } = record;
      state.progress[id] = { correct, answer, answeredAt };
      imported++;
    }
    const newFlags = [...new Set(flags)].filter(id => !state.flags[id]);
    for (const id of newFlags) state.flags[id] = true;
    save();
    renderHistory();
    status.textContent = imported === 1 ? 'Imported 1 result.' : `Imported ${imported} results.`;
    const kept = entries.length - imported;
    if (kept) status.textContent += ` Kept ${kept} existing ${kept === 1 ? 'result' : 'results'}.`;
    if (newFlags.length) status.textContent += ` Added ${newFlags.length} ${newFlags.length === 1 ? 'flag' : 'flags'}.`;
  } catch {
    status.textContent = 'Could not import this file. Choose a JSON backup exported by this quiz.';
  }
}

function openQuiz() {
  showView('quiz');
  byId('session-title').focus();
  window.scrollTo(0, 0);
}

byId('pool').addEventListener('change', event => {
  state.pool = event.target.value;
  byId('build-error').hidden = true;
  renderSetup();
  save();
});

byId('builder').addEventListener('submit', event => {
  event.preventDefault();
  const counts = Object.fromEntries(weeks.map(week => [
    week, Number(byId(`count-${week}`).value)
  ]));
  const ids = shuffle(weeks.flatMap(week =>
    shuffle(eligible(week)).slice(0, counts[week]).map(item => item.id)));
  if (!ids.length) {
    const error = byId('build-error');
    error.textContent = 'Choose at least one available question.';
    error.hidden = false;
    return;
  }
  if (state.session && !state.session.submitted &&
      !window.confirm('Replace your current quiz with a new one?')) return;
  state.counts = counts;
  state.session = { ids, answers: {}, submitted: false };
  byId('build-error').hidden = true;
  openQuiz();
});

byId('quiz').addEventListener('submit', event => {
  event.preventDefault();
  const session = state.session;
  if (session.submitted) return;
  const unanswered = session.ids.filter(id => session.answers[id] === undefined).length;
  if (unanswered && !window.confirm(`Submit with ${unanswered} unanswered?`)) return;
  for (const [id, answer] of Object.entries(session.answers)) {
    state.progress[id] = { correct: answer === questions[id].correct, answer, answeredAt: Date.now() };
  }
  session.submitted = true;
  openQuiz();
});

byId('back').addEventListener('click', () => {
  showView('setup');
  byId('pool').focus();
});
byId('resume').addEventListener('click', openQuiz);
byId('open-history').addEventListener('click', () => {
  showView('history');
  byId('history-title').focus();
  window.scrollTo(0, 0);
});
byId('history-back').addEventListener('click', () => {
  showView('setup');
  byId('open-history').focus();
});
byId('history-filter').addEventListener('change', event => {
  state.historyFilter = event.target.value;
  renderHistory();
  save();
});
byId('export-history').addEventListener('click', exportHistory);
byId('import-history').addEventListener('click', () => byId('history-file').click());
byId('history-file').addEventListener('change', event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) importHistory(file);
});

const dialog = byId('reset-dialog');
byId('reset').addEventListener('click', () => {
  dialog.returnValue = '';
  dialog.showModal();
});
dialog.addEventListener('close', () => {
  if (dialog.returnValue !== 'reset') return;
  state = { ...initialState(), theme: state.theme };
  byId('build-error').hidden = true;
  byId('history-transfer-status').textContent = '';
  showView('setup');
});

function applyTheme() {
  if (state.theme) document.documentElement.dataset.theme = state.theme;
  const dark = state.theme === 'dark' ||
    (!state.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  byId('theme').textContent = dark ? 'Light mode' : 'Dark mode';
}

byId('theme').addEventListener('click', () => {
  state.theme = byId('theme').textContent === 'Light mode' ? 'light' : 'dark';
  applyTheme();
  save();
});

applyTheme();
showView(state.view === 'history' || (state.view === 'quiz' && state.session) ? state.view : 'setup');
