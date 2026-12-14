import { durationMs, milestones, timerName } from './shared-timer.mjs';

export function presetStore(storage, instructorDigest, kind) {
  const key = 'class-timers:' + instructorDigest + ':' + kind + ':v1';
  function list() {
    const data = JSON.parse(storage.getItem(key) ?? '[]');
    if (!Array.isArray(data)) throw new Error('Saved presets could not be read.');
    return data;
  }

  return {
    list,
    save(name, draft) {
      const label = timerName(name);
      const duration = ({ minutes, seconds }) => {
        durationMs(minutes, seconds);
        return { minutes, seconds };
      };
      const values = kind === 'custom'
        ? duration(draft)
        : Object.fromEntries(milestones.map(timer => [timer.id, duration(draft[timer.id])]));
      const preset = { name: label, values };
      storage.setItem(key, JSON.stringify([...list().filter(item => item.name !== label), preset]));
      return preset;
    }
  };
}
