import { sandboxContext, startCanvasPublisher } from './shared-runtime.mjs';

miro.board.ui.on('icon:click', async () => {
  await miro.board.ui.openPanel({ url: new URL('shared-panel.html', window.location.href).href });
});

let context;
try {
  context = await sandboxContext(miro.board);
  await navigator.locks.request('class-timers-publisher-' + context.config.boardId, async () => {
    const stop = await startCanvasPublisher(context);
    await new Promise(resolve => window.addEventListener('pagehide', resolve, { once: true }));
    await stop();
  });
} catch (error) {
  if (context) await context.storage.set('status', 'Countdown publisher unavailable. ' + error.message).catch(console.error);
  console.error('Class Timers sandbox unavailable', error);
}
