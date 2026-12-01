import { context, reddit, redis } from '@devvit/web/server';
import { dayOf } from '../../shared/days';
import { shapeForDay } from './game';

/** Create (once) the post for a day. Returns the post id. */
export async function ensureDayPost(day = dayOf(Date.now()), force = false): Promise<string> {
  const existing = await redis.hGet('posts', String(day));
  if (existing && !force) return existing;
  const s = shapeForDay(day);
  const post = await reddit.submitCustomPost({
    subredditName: context.subredditName!,
    title: `Hive Atlas #${day}: draw ${s.name} from memory`,
    entry: 'default',
    postData: { day },
  });
  await redis.hSet('posts', { [String(day)]: post.id });
  return post.id;
}
