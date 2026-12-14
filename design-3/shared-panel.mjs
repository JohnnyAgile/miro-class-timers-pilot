import { controlMilestone, customTimer, durationMs, milestonePhase, milestones, setMilestone, snapshotMilestones } from './shared-timer.mjs';
import { sandboxContext } from './shared-runtime.mjs';
import { presetStore } from './presets.mjs';

const form = document.querySelector('#break-form');
const select = document.querySelector('#milestone');
const minutes = document.querySelector('#minutes');
const seconds = document.querySelector('#seconds');
const apply = document.querySelector('#apply');
const inputError = document.querySelector('#input-error');
const list = document.querySelector('#milestone-status');
const status = document.querySelector('#status');
const retry = document.querySelector('#retry');
const customFields = document.querySelector('#custom-fields');
const customName = document.querySelector('#custom-name');
const customPresets = document.querySelector('#custom-presets');
const saveCustom = document.querySelector('#save-custom');
const customFeedback = document.querySelector('#custom-feedback');
const classPresets = document.querySelector('#class-presets');
const classForm = document.querySelector('#class-preset-form');
const classDurations = document.querySelector('#class-durations');
const classFeedback = document.querySelector('#class-feedback');
const controls = Array.from(document.querySelectorAll('#timer-controls button'));
let context;
let schedule = {};
let saving = false;

const displays = [];
function addTimer(timer) {
  select.add(new Option(timer.label, timer.id));
  const row = document.createElement('li');
  row.style.setProperty('--tile-tint', timer.tint);
  const icon = document.createElement('span');
  icon.className = 'timer-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = timer.icon;
  const body = document.createElement('div');
  body.className = 'timer-label';
  const label = document.createElement('strong');
  label.textContent = timer.label;
  const state = document.createElement('span');
  state.className = 'timer-state';
  state.textContent = 'Not set';
  state.dataset.tone = 'idle';
  const time = document.createElement('span');
  time.className = 'timer-value';
  time.setAttribute('role', 'timer');
  time.setAttribute('aria-label', timer.label + ' time remaining');
  time.textContent = '—';
  body.append(label, state);
  row.append(icon, body, time);
  list.append(row);
  displays.push({ row, label, state, time });
}
milestones.forEach(addTimer);

function render() {
  const now = Date.now();
  const phase = milestonePhase(schedule[select.value], now);
  const isCustom = select.value === customTimer.id;
  customFields.hidden = !isCustom;
  saveCustom.hidden = !isCustom;
  saveCustom.disabled = !context || saving;
  customFeedback.hidden = !isCustom;
  apply.disabled = !context || saving;
  for (const button of classForm.querySelectorAll('button')) button.disabled = !context || saving;
  for (const button of controls) {
    const allowed = { more: phase === 'running', less: phase === 'running', pause: phase === 'running',
      resume: phase === 'paused', reset: phase !== 'unset' };
    button.disabled = !context || saving || !allowed[button.dataset.action];
  }
  snapshotMilestones(schedule, now, Boolean(context?.groups.custom)).forEach((timer, index) => {
    const { row, label, state, time } = displays[index];
    row.hidden = !timer.label;
    if (label.textContent !== timer.label) {
      label.textContent = timer.label;
      time.setAttribute('aria-label', timer.label + ' time remaining');
    }
    if (state.textContent !== timer.status) {
      state.textContent = timer.status;
      state.dataset.tone = timer.tone;
    }
    if (time.textContent !== timer.display) time.textContent = timer.display;
  });
}

async function update(transform, feedback = inputError) {
  if (saving || !context) return;
  saving = true;
  feedback.textContent = '';
  feedback.hidden = true;
  render();
  try {
    const { config, storage } = context;
    await navigator.locks.request('class-timers-edit-' + config.boardId, async () => {
      const latest = (await storage.get('schedule')) ?? {};
      const next = transform(latest);
      await storage.set('schedule', next);
      schedule = next;
    });
  } catch (error) {
    feedback.textContent = error.message;
    feedback.hidden = false;
  } finally {
    saving = false;
    render();
  }
}

select.addEventListener('change', () => {
  inputError.hidden = true;
  render();
});

form.addEventListener('submit', event => {
  event.preventDefault();
  const id = select.value;
  const chosenMinutes = minutes.value;
  const chosenSeconds = seconds.value;
  const chosenName = customName.value;
  void update(latest => {
    const now = Date.now();
    return setMilestone(latest, id, now + durationMs(chosenMinutes, chosenSeconds), now, chosenName);
  });
});

for (const button of controls) {
  button.addEventListener('click', () => {
    const id = select.value;
    void update(latest => controlMilestone(latest, id, button.dataset.action, Date.now()));
  });
}

retry.addEventListener('click', async () => {
  retry.disabled = true;
  try {
    await context.storage.set('retry', Date.now());
  } catch (error) {
    status.textContent = error.message;
  } finally {
    retry.disabled = false;
  }
});

function connectPresetControls(store, saved, name, read, write, save, feedback) {
  function refresh(selected = '') {
    saved.length = 1;
    for (const preset of store.list()) saved.add(new Option(preset.name, preset.name));
    saved.value = selected;
  }

  saved.addEventListener('change', () => {
    try {
      const preset = store.list().find(item => item.name === saved.value);
      if (!preset) return;
      name.value = preset.name;
      write(preset.values);
      feedback.textContent = 'Preset loaded. Ready to start.';
      feedback.hidden = false;
    } catch (error) {
      feedback.textContent = error.message;
      feedback.hidden = false;
    }
  });

  save.addEventListener('click', () => {
    try {
      const preset = store.save(name.value, read());
      refresh(preset.name);
      feedback.textContent = 'Saved in this browser.';
    } catch (error) {
      feedback.textContent = error.message;
    }
    feedback.hidden = false;
  });

  try {
    refresh();
  } catch (error) {
    feedback.textContent = error.message;
    feedback.hidden = false;
  }
}

function connectClassPresets(store) {
  const fields = milestones.map(timer => {
    const group = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = timer.label;
    const durationFields = document.createElement('div');
    durationFields.className = 'duration-fields';
    const inputs = ['Minutes', 'Seconds'].map((field, index) => {
      const label = document.createElement('label');
      label.textContent = field;
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0';
      input.max = index ? '59' : '1440';
      input.value = '0';
      input.required = true;
      label.append(input);
      durationFields.append(label);
      return input;
    });
    group.append(legend, durationFields);
    classDurations.append(group);
    return { id: timer.id, minutes: inputs[0], seconds: inputs[1] };
  });

  function read() {
    return Object.fromEntries(fields.map(field => [field.id, { minutes: field.minutes.value, seconds: field.seconds.value }]));
  }

  connectPresetControls(store, document.querySelector('#saved-class'), document.querySelector('#class-name'), read,
    values => {
      for (const field of fields) {
        field.minutes.value = values[field.id].minutes;
        field.seconds.value = values[field.id].seconds;
      }
    }, document.querySelector('#save-class'), classFeedback);

  classForm.addEventListener('submit', event => {
    event.preventDefault();
    const draft = read();
    void update(latest => {
      const now = Date.now();
      const fromDraft = fields.map(({ id }) => [id, now + durationMs(draft[id].minutes, draft[id].seconds)]);
      return { ...latest, ...Object.fromEntries(fromDraft) };
    }, classFeedback);
  });
}

try {
  if (window.parent === window || !window.miro) throw new Error('Open Class Timers from the Miro sandbox.');
  const connected = await sandboxContext(window.miro.board);
  await connected.storage.onValue('schedule', value => {
    schedule = value ?? {};
    render();
  });
  await connected.storage.onValue('status', value => {
    status.textContent = value ?? 'Ready';
    retry.hidden = !value?.includes('older countdown');
  });
  const browserStorage = { getItem: key => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value) };
  if (connected.groups.custom) {
    addTimer(customTimer);
    connectPresetControls(presetStore(browserStorage, connected.config.instructorDigest, 'custom'),
      customPresets, customName, () => ({ minutes: minutes.value, seconds: seconds.value }),
      values => { minutes.value = values.minutes; seconds.value = values.seconds; }, saveCustom, customFeedback);
  }
  connectClassPresets(presetStore(browserStorage, connected.config.instructorDigest, 'class'));
  classPresets.hidden = false;
  context = connected;
  render();
  setInterval(render, 250);
} catch (error) {
  status.textContent = 'Countdown unavailable. ' + error.message;
}
