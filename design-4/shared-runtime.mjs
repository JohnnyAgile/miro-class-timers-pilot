import { connectSandbox, customTimer, milestones, publishMilestones, snapshotMilestones } from './shared-timer.mjs';

export async function sandboxContext(board) {
  const response = await fetch('./sandbox-config.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('The sandbox configuration is unavailable.');
  const settings = await response.json();
  const { id: boardId } = await board.getInfo();
  const boardConfig = settings.boards ? settings.boards[boardId] : (settings.boardId === boardId ? settings : undefined);
  if (!boardConfig) throw new Error('Open this preview on a configured sandbox board.');
  const config = { ...boardConfig, boardId, instructorDigest: settings.instructorDigest };
  const timers = config.timerStrips?.custom?.length ? [...milestones, customTimer] : milestones;
  const ids = timers.flatMap(timer => config.timerStrips?.[timer.id] ?? []);
  if (new Set(ids).size !== ids.length || milestones.some(timer => !config.timerStrips?.[timer.id]?.length)) {
    throw new Error('Each class timer needs its own sandbox board strips.');
  }
  const strips = await connectSandbox(board, { ...config, stripIds: ids });
  const byId = new Map(strips.map(strip => [strip.id, strip]));
  const groups = Object.fromEntries(timers.map(timer => [timer.id, config.timerStrips[timer.id].map(id => byId.get(id))]));
  return { config, groups, storage: board.storage.collection('class-timers-v1') };
}

export async function startCanvasPublisher({ storage, groups, clock = Date.now, tickMs = 250 }) {
  let schedule;
  const published = new Map();
  const failures = new Set();
  let retryRequested = false;
  let interval;
  let sending = false;
  let reported;
  let generation = 0;
  let lastNoticeFailed = false;

  async function report(message) {
    if (reported === message) return;
    try {
      await storage.set('status', message);
      reported = message;
      lastNoticeFailed = false;
    } catch (error) {
      lastNoticeFailed = true;
      console.error('Could not publish timer status', error);
    }
  }

  async function tick() {
    if (sending || schedule === undefined) return;
    const startedGeneration = generation;
    const snapshot = snapshotMilestones(schedule, clock(), Boolean(groups.custom));
    sending = true;
    try {
      const retryFailed = retryRequested;
      retryRequested = false;
      await publishMilestones(groups, snapshot, published, failures, retryFailed);
      const tiles = failures.size === 1 ? '1 timer tile' : failures.size + ' timer tiles';
      const message = failures.size
        ? tiles + ' could not be updated. The board may show an older countdown. Unlock any locked tiles and retry.'
        : snapshot.some(timer => timer.active) ? 'Running on the board' :
        snapshot.some(timer => timer.status === 'Paused') ? 'Paused on the board' :
        Object.keys(schedule).length ? 'All set timers have ended' : 'Ready';
      await report(message);
      if (!snapshot.some(timer => timer.active) && generation === startedGeneration && !lastNoticeFailed) {
        clearInterval(interval);
      }
    } catch (error) {
      await report(error.message + ' The board may show an older countdown.');
      if (generation === startedGeneration) clearInterval(interval);
    } finally {
      sending = false;
    }
  }

  function wake() {
    generation++;
    clearInterval(interval);
    interval = setInterval(tick, tickMs);
    void tick();
  }

  function update(value) {
    schedule = value;
    if (value !== undefined) wake();
  }

  function retry(value) {
    if (value === undefined || schedule === undefined) return;
    retryRequested = true;
    wake();
  }

  await storage.onValue('schedule', update);
  await storage.onValue('retry', retry);
  return async () => {
    clearInterval(interval);
    await Promise.all([storage.offValue('schedule', update), storage.offValue('retry', retry)]);
  };
}
