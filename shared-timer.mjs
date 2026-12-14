export function durationMs(minutes, seconds) {
  const valid = /^\d+$/.test(minutes) && /^\d+$/.test(seconds);
  const wholeMinutes = Number(minutes);
  const wholeSeconds = Number(seconds);
  if (!valid || wholeMinutes > 1440 || wholeSeconds > 59) {
    throw new Error('Enter whole minutes and 0–59 seconds.');
  }
  const total = wholeMinutes * 60 + wholeSeconds;
  if (total < 1 || total > 86_400) throw new Error('Choose a countdown between 1 second and 24 hours.');
  return total * 1000;
}

export function countdownState(deadline, now) {
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const minutesField = String(Math.floor(seconds / 60) % 60).padStart(2, '0');
  const secondsField = String(seconds % 60).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const prefix = hours ? String(hours).padStart(2, '0') + ':' : '';
  return { seconds, display: prefix + minutesField + ':' + secondsField, ended: seconds === 0 };
}

export async function connectSandbox(board, config) {
  if (!config.boardId || !config.instructorDigest || !config.stripIds.length) {
    throw new Error('This preview needs a configured sandbox board and timer strips.');
  }
  const [info, user] = await Promise.all([board.getInfo(), board.getUserInfo()]);
  if (info.id !== config.boardId) throw new Error('Open this preview on its configured sandbox board.');
  if (!user?.id) throw new Error('Sign in as the sandbox instructor.');
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(user.id));
  const digest = Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
  if (digest !== config.instructorDigest) throw new Error('Only the configured sandbox instructor can start a timer.');
  const strips = await Promise.all(config.stripIds.map(id => board.getById(id)));
  if (strips.some(strip => strip?.type !== 'text' || !strip.parentId)) {
    throw new Error('A timer strip is missing from its breakout frame.');
  }
  return strips;
}

export const milestones = [
  { id: 'nextBreak', label: 'Next Break' },
  { id: 'lunchBreak', label: 'Lunch Break' },
  { id: 'endOfClass', label: 'End of Class' }
];

export const customTimer = { id: 'custom', label: 'Custom timer' };

function isTimerId(id) {
  return id === customTimer.id || milestones.some(timer => timer.id === id);
}

export function timerName(value) {
  const name = value.trim();
  if (!name || Array.from(name).length > 32) throw new Error('Enter a name of 1–32 characters.');
  return name;
}

export function setMilestone(schedule, id, deadline, now, label) {
  if (!isTimerId(id)) throw new Error('Choose a class timer.');
  if (!Number.isFinite(deadline) || deadline <= now) throw new Error('Choose a countdown greater than zero.');
  const next = { ...schedule, [id]: deadline };
  if (id === customTimer.id) next.customLabel = timerName(label ?? '');
  return next;
}

export function milestonePhase(timer, now) {
  if (timer === undefined) return 'unset';
  if (typeof timer === 'object') return 'paused';
  return timer > now ? 'running' : 'ended';
}

export function controlMilestone(schedule, id, action, now) {
  if (!isTimerId(id)) throw new Error('Choose a class timer.');
  const current = schedule[id];
  const phase = milestonePhase(current, now);
  if (action === 'reset') {
    const next = { ...schedule };
    delete next[id];
    if (id === customTimer.id) delete next.customLabel;
    return next;
  }
  if (action === 'resume') {
    if (phase !== 'paused') throw new Error('Choose a paused timer.');
    return { ...schedule, [id]: now + current.remainingMs };
  }
  if (phase !== 'running') throw new Error('Choose a running timer.');
  if (action === 'pause') return { ...schedule, [id]: { remainingMs: current - now, deadline: current } };
  const minutes = { more: 5, less: -5 }[action];
  if (minutes === undefined) throw new Error('Unknown timer action.');
  return { ...schedule, [id]: current + minutes * 60_000 };
}

function urgency(seconds) {
  if (seconds === 0) return { status: 'Time’s up', color: '#fce2e4' };
  if (seconds <= 60) return { status: 'Due soon', color: '#fce2e4' };
  if (seconds <= 300) return { status: 'Approaching', color: '#fff0bd' };
  return { status: 'On track', color: '#def3e4' };
}

export function snapshotMilestones(schedule, now, includeCustom = false) {
  const timers = includeCustom ? [...milestones, { ...customTimer, label: schedule.customLabel ?? '' }] : milestones;
  return timers.map(timer => {
    const deadline = schedule[timer.id];
    if (deadline === undefined) {
      return { ...timer, display: '—', status: 'Not set', color: '#eef1f7', active: false };
    }
    if (milestonePhase(deadline, now) === 'paused') {
      const frozen = countdownState(deadline.remainingMs, 0);
      return { ...timer, ...frozen, status: 'Paused', color: '#e0ebff', active: false };
    }
    const state = countdownState(deadline, now);
    return { ...timer, ...state, ...urgency(state.seconds), active: !state.ended };
  });
}

function htmlText(label) {
  return label.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export async function publishMilestones(groups, snapshot, published, failures = new Set(), retryFailed = false) {
  const updates = snapshot.flatMap(timer => {
    const content = timer.label
      ? '<p><strong>' + htmlText(timer.label) + ' · ' + timer.display + '</strong></p><p>' + timer.status + '</p>'
      : '<p>&nbsp;</p>';
    return groups[timer.id].map(async strip => {
      const failed = failures.has(strip);
      if (failed ? !retryFailed : published.get(strip) === content) return;
      try {
        strip.content = content;
        strip.style.fillColor = timer.label ? timer.color : '#ffffff';
        strip.style.fontSize = timer.id === customTimer.id ? 18 : 22;
        await strip.sync();
        published.set(strip, content);
        failures.delete(strip);
      } catch {
        failures.add(strip);
      }
    });
  });
  await Promise.all(updates);
}
