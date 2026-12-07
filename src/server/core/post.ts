import { context, reddit, redis } from '@devvit/web/server';
import { dayOf } from '../../shared/days';
import { places, recapText } from './game';
import { store } from './store';

/** Create (once) the post for a day. Returns the post id. */
export async function ensureDayPost(day = dayOf(Date.now()), force = false): Promise<string> {
  const existing = await redis.hGet('posts', String(day));
  if (existing && !force) return existing;
  const s = (await places(store, day)).of(day);
  const post = await reddit.submitCustomPost({
    subredditName: context.subredditName!,
    title: `Hive Atlas #${day}: draw ${s.name} from memory`,
    entry: 'default',
    postData: { day },
  });
  await redis.hSet('posts', { [String(day)]: post.id });
  return post.id;
}

/** Once per day: the app comments yesterday's hive under the new post and pins it. */
export async function postRecap(day: number, postId: string): Promise<void> {
  if (!(await store.hSetNX('recaps', String(day), postId))) return;
  const text = await recapText(store, day);
  if (!text) return;
  const comment = await reddit.submitComment({ id: postId as `t3_${string}`, text });
  try {
    await comment.distinguish(true);
  } catch (e) {
    console.log('recap pin failed', e);
  }
}
