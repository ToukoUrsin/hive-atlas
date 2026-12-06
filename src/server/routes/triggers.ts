import { Hono } from 'hono';
import type { TriggerResponse } from '@devvit/web/shared';
import { ensureDayPost } from '../core/post';
import { rescoreAll } from '../core/game';
import { store } from '../core/store';

export const triggers = new Hono();

triggers.post('/on-app-install', async (c) => {
  try {
    const id = await ensureDayPost();
    return c.json<TriggerResponse>({ status: 'success', message: `Today's post: ${id}` }, 200);
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<TriggerResponse>({ status: 'error', message: 'Failed to create post' }, 400);
  }
});

triggers.post('/on-app-upgrade', async (c) => {
  try {
    const n = await rescoreAll(store, Date.now());
    return c.json<TriggerResponse>({ status: 'success', message: `Re-scored ${n} plays` }, 200);
  } catch (error) {
    console.error(`Error re-scoring: ${error}`);
    return c.json<TriggerResponse>({ status: 'error', message: 'Re-score failed' }, 400);
  }
});
