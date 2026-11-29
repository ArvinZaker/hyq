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
    needsReview: {},
    historyFilter: 'all',
    historyWeek: 'all',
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
    for (const field of ['progress', 'flags', 'needsReview']) {
      restored[field] = Object.fromEntries(Object.entries(restored[field]).filter(([id]) => Object.hasOwn(questions, id)));
    }
    for (const [week, title] of Object.entries(restored.lectures)) {
      if (!questionBank[week]?.lectures.includes(title)) delete restored.lectures[week];
    }
    if (restored.session) {
      const session = restored.session;
      session.ids = session.ids.filter(id => Object.hasOwn(questions, id));
      if (!session.ids.length) restored.session = null;
      else session.answers = Object.fromEntries(Object.entries(session.answers)
        .filter(([id]) => session.ids.includes(id)));
    }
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

const iconPaths = {
  flag: 'M5 21V4m0 1c4-5 10 3 14-1v10c-4 4-10-4-14 1',
  marker: 'm13 5 6 6m-9 2 3 3m-7 3-3 1 1-3L15 5a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20H4m8 1h8',
  thumbsDown: 'M7 3v11m0-10h10a2 2 0 0 1 2 1.7l1 6a2 2 0 0 1-2 2.3h-4l.7 3.4a2.2 2.2 0 0 1-2.2 2.6L7 14H4V4h3Z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5m-7 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z',
  moon: 'M20.5 15.5A9 9 0 0 1 8.5 3.5a9 9 0 1 0 12 12Z'
};

function setIcon(button, name, label) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', iconPaths[name]);
  svg.append(path);
  button.replaceChildren(svg);
  button.setAttribute('aria-label', label);
  button.title = label;
}

function stemContent(text, ranges) {
  const stem = content('span', text);
  if (!ranges.length) return stem;
  const walker = document.createTreeWalker(stem, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  let offset = 0;
  for (const node of nodes) {
    const value = node.data;
    const end = offset + value.length;
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const [start, stop] of ranges) {
      if (stop <= offset || start >= end) continue;
      const from = Math.max(0, start - offset);
      const to = Math.min(value.length, stop - offset);
      fragment.append(value.slice(cursor, from));
      const mark = document.createElement('mark');
      mark.textContent = value.slice(from, to);
      fragment.append(mark);
      cursor = to;
    }
    if (cursor > 0) {
      fragment.append(value.slice(cursor));
      node.replaceWith(fragment);
    }
    offset = end;
  }
  return stem;
}

function selectedOffsets(stem) {
  const selected = window.getSelection();
  if (!selected || selected.isCollapsed || !selected.rangeCount) return null;
  const range = selected.getRangeAt(0);
  if (!stem.contains(range.startContainer) || !stem.contains(range.endContainer)) return null;
  const before = range.cloneRange();
  before.selectNodeContents(stem);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  return [start, start + range.toString().length];
}

function toggleHighlight(ranges, [start, end]) {
  if (ranges.some(([left, right]) => left <= start && end <= right)) {
    return ranges.flatMap(([left, right]) => {
      if (right <= start || left >= end) return [[left, right]];
      return [[left, start], [end, right]].filter(([a, b]) => a < b);
    });
  }
  const merged = [];
  for (const range of [...ranges, [start, end]].sort(([a], [b]) => a - b)) {
    const previous = merged.at(-1);
    if (previous && range[0] <= previous[1]) previous[1] = Math.max(previous[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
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
  const answered = Object.values(state.progress);
  const correct = answered.filter(record => record.correct).length;
  byId('overall-accuracy').textContent = answered.length
    ? `Overall accuracy · ${Math.round(100 * correct / answered.length)}% (${correct} of ${answered.length} correct)`
    : 'Overall accuracy · Answer a question to see your score';
  byId('weeks').replaceChildren(...weeks.map(week => {
    const section = questionBank[week];
    const block = node('div', null, 'week-block');
    const overview = node('div', null, 'week-overview');
    const label = node('label', `Week ${week} · ${section.title}`);
    label.htmlFor = `count-${week}`;
    const chart = node('div', null, 'week-chart');
    chart.setAttribute('role', 'img');
    const statuses = ['correct', 'incorrect', 'unused'];
    const segments = statuses.map(status => node('span', null, `chart-${status}`));
    const counts = statuses.map(status => node('span', null, `count-${status}`));
    const accuracy = node('span', null, 'week-accuracy');
    chart.append(...segments);
    const breakdown = node('div', null, 'week-breakdown');
    breakdown.append(counts[0], ' / ', counts[1], ' / ', counts[2]);
    const progress = node('div', null, 'week-progress');
    progress.append(chart, breakdown);
    overview.append(label, progress, accuracy);
    const controls = node('div', null, 'week-controls');
    const row = node('div', null, 'week-count');
    const availability = node('small', null, 'availability');
    availability.id = `available-${week}`;
    const input = node('input');
    input.type = 'number';
    input.id = label.htmlFor;
    input.setAttribute('aria-describedby', availability.id);
    input.min = 0;
    input.step = 1;
    function updateAvailability() {
      const available = eligible(week).length;
      const selected = state.lectures[week];
      const scope = section.items.filter(item => !selected || item.lecture === selected);
      const results = scope.map(item => state.progress[item.id]).filter(Boolean);
      const right = results.filter(record => record.correct).length;
      const wrong = results.length - right;
      const unused = scope.length - results.length;
      availability.textContent = `/ ${available}`;
      availability.setAttribute('aria-label', `${available} questions available`);
      chart.setAttribute('aria-label', `${right} correct, ${wrong} incorrect, ${unused} unused`);
      [right, wrong, unused].forEach((count, index) => {
        segments[index].style.flexGrow = count;
        const status = statuses[index];
        counts[index].textContent = String(count);
        counts[index].title = `${count} ${status}`;
      });
      accuracy.textContent = results.length ? `${Math.round(100 * right / results.length)}% correct` : '';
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
    row.append(input, availability);
    controls.append(row);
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
      controls.append(lecture);
    }
    block.append(overview, controls);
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

function sampleByLecture(items, count) {
  const byLecture = new Map();
  for (const item of items) {
    if (!byLecture.has(item.lecture)) byLecture.set(item.lecture, []);
    byLecture.get(item.lecture).push(item.id);
  }
  let groups = [...byLecture.values()].map(shuffle);
  const selected = [];
  while (groups.length && selected.length < count) {
    for (const group of shuffle(groups)) {
      selected.push(group.pop());
      if (selected.length === count) break;
    }
    groups = groups.filter(group => group.length);
  }
  return selected;
}

function randomizedChoices(item) {
  const indexes = item.choices.map((_, index) => index);
  // Keep original letters where imported explanations may refer to those choices.
  const positional = /\b[B-E]\b|\(A\)|\b(?:option|choice) A\b|(?:^|[.!?] )A (?=is|has|describes|lists|suggests|points|was|reverses|\()/;
  return positional.test(item.rationale) ? indexes : shuffle(indexes);
}

function questionMarkButton(id, kind, onChange) {
  const isFlag = kind === 'flags';
  const marks = state[kind];
  const button = node('button', null, `quiet icon-button ${isFlag ? 'flag-tool' : 'review-tool'}`);
  button.type = 'button';
  function update() {
    const label = isFlag ? (marks[id] ? 'Remove flag' : 'Flag question') :
      (marks[id] ? 'Remove thumbs-down mark' : 'Mark question for rewriting');
    setIcon(button, isFlag ? 'flag' : 'thumbsDown', label);
    button.setAttribute('aria-pressed', String(Boolean(marks[id])));
  }
  button.addEventListener('click', () => {
    if (marks[id]) delete marks[id];
    else marks[id] = true;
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
  const legend = node('legend');
  const highlighted = session.highlights ??= {};
  const strikes = session.strikes ??= {};
  let ranges = Array.isArray(highlighted[id]) ? highlighted[id] : [];
  let stem = stemContent(item.stem, ranges);
  if (highlighted[id] === true) {
    ranges = [[0, stem.textContent.length]];
    stem = stemContent(item.stem, ranges);
  }
  legend.append(`${index + 1}. `, stem);
  const tools = node('div', null, 'question-tools');
  tools.append(questionMarkButton(id, 'flags'), questionMarkButton(id, 'needsReview'));
  if (!review) {
    const marker = node('button', null, 'quiet icon-button marker-tool');
    marker.type = 'button';
    setIcon(marker, 'marker', 'Highlight selected text');
    marker.setAttribute('aria-pressed', 'false');
    let marking = false;
    function markSelection() {
      const selection = selectedOffsets(stem);
      if (!selection || selection[0] === selection[1]) return false;
      ranges = highlighted[id] = toggleHighlight(ranges, selection);
      const next = stemContent(item.stem, ranges);
      stem.replaceWith(next);
      stem = next;
      window.getSelection()?.removeAllRanges();
      save();
      return true;
    }
    marker.addEventListener('pointerdown', event => {
      if (selectedOffsets(stem)) event.preventDefault();
    });
    marker.addEventListener('click', () => {
      if (markSelection()) return;
      marking = !marking;
      marker.setAttribute('aria-pressed', String(marking));
      legend.classList.toggle('marker-active', marking);
    });
    legend.addEventListener('pointerup', () => {
      if (marking) markSelection();
    });
    legend.addEventListener('keyup', () => {
      if (marking) markSelection();
    });
    tools.append(marker);
  }
  card.append(tools);
  fieldset.append(legend);
  if (review) fieldset.append(node('p', item.lecture, 'week-tag'));
  const order = session.choiceOrder?.[id] ?? item.choices.map((_, index) => index);
  order.forEach((choiceIndex, position) => {
    const choice = item.choices[choiceIndex];
    const letter = String.fromCharCode(65 + position);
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
    label.append(radio, content('span', `${letter}. ${choice}`));
    const row = node('div', null, 'choice-row');
    row.append(label);
    if (!review) {
      const strike = node('button', '×', 'quiet strike-tool');
      strike.type = 'button';
      strike.setAttribute('aria-label', `Cross out answer ${letter}`);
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
  if (review) {
    const feedback = node('div', null, 'feedback');
    const status = selected === undefined ? 'Unanswered' : correct ? 'Correct' : 'Incorrect';
    feedback.append(
      node('h3', `${status} · Answer ${String.fromCharCode(65 + order.indexOf(item.correct))}`),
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
  byId('history-week').value = state.historyWeek;
  const marks = { flagged: state.flags, 'needs-review': state.needsReview }[filter];
  const ids = Object.keys(marks ?? state.progress);
  const entries = ids.map(id => [id, state.progress[id]])
    .filter(([id]) => state.historyWeek === 'all' || questions[id].week === state.historyWeek)
    .filter(([, record]) => marks || filter === 'all' || record.correct === (filter === 'correct'))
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
    const controls = node('div', null, 'actions history-transfer');
    controls.append(
      questionMarkButton(id, 'flags', filter === 'flagged' ? renderHistory : undefined),
      questionMarkButton(id, 'needsReview', filter === 'needs-review' ? renderHistory : undefined)
    );
    card.append(
      content('p', `**Correct answer** · ${item.choices[item.correct]}`),
      content('p', item.rationale),
      node('p', item.source, 'week-tag'),
      controls
    );
    return card;
  }));
}

function exportHistory() {
  const backup = {
    format: historyFormat, version: 1, progress: state.progress,
    flags: Object.keys(state.flags), needsReview: Object.keys(state.needsReview)
  };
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
    if (retiredQuestionIds.has(id)) continue;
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
  const needsReview = backup.needsReview ?? [];
  for (const marks of [flags, needsReview]) {
    if (!Array.isArray(marks) || marks.some(id =>
      typeof id !== 'string' || (!Object.hasOwn(questions, id) && !retiredQuestionIds.has(id)))) {
      throw new Error('Invalid question marks');
    }
  }
  const activeEntries = entries.filter(([id]) => !retiredQuestionIds.has(id));
  return {
    entries: activeEntries,
    flags: flags.filter(id => !retiredQuestionIds.has(id)),
    needsReview: needsReview.filter(id => !retiredQuestionIds.has(id)),
    skipped: entries.length - activeEntries.length +
      [...flags, ...needsReview].filter(id => retiredQuestionIds.has(id)).length
  };
}

async function importHistory(file) {
  const status = byId('history-transfer-status');
  try {
    const { entries, flags, needsReview, skipped } = parseHistory(await file.text());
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
    const newReviews = [...new Set(needsReview)].filter(id => !state.needsReview[id]);
    for (const id of newReviews) state.needsReview[id] = true;
    save();
    renderHistory();
    status.textContent = imported === 1 ? 'Imported 1 result.' : `Imported ${imported} results.`;
    const kept = entries.length - imported;
    if (kept) status.textContent += ` Kept ${kept} existing ${kept === 1 ? 'result' : 'results'}.`;
    if (newFlags.length) status.textContent += ` Added ${newFlags.length} ${newFlags.length === 1 ? 'flag' : 'flags'}.`;
    if (newReviews.length) status.textContent += ` Marked ${newReviews.length} for rewriting.`;
    if (skipped) status.textContent += ' Skipped entries for removed questions.';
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
    sampleByLecture(eligible(week), counts[week])));
  if (!ids.length) {
    const error = byId('build-error');
    error.textContent = 'Choose at least one available question.';
    error.hidden = false;
    return;
  }
  if (state.session && !state.session.submitted &&
      !window.confirm('Replace your current quiz with a new one?')) return;
  state.counts = counts;
  const choiceOrder = Object.fromEntries(ids.map(id => [id, randomizedChoices(questions[id])]));
  state.session = { ids, choiceOrder, answers: {}, submitted: false };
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
const historyWeek = byId('history-week');
for (const week of ['all', ...weeks]) {
  const option = node('option', week === 'all' ? 'All weeks' : `Week ${week}`);
  option.value = week;
  historyWeek.append(option);
}
historyWeek.addEventListener('change', event => {
  state.historyWeek = event.target.value;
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
  setIcon(byId('theme'), dark ? 'sun' : 'moon', dark ? 'Switch to light mode' : 'Switch to dark mode');
}

byId('theme').addEventListener('click', () => {
  const dark = state.theme === 'dark' ||
    (!state.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  state.theme = dark ? 'light' : 'dark';
  applyTheme();
  save();
});

applyTheme();
showView(state.view === 'history' || (state.view === 'quiz' && state.session) ? state.view : 'setup');
