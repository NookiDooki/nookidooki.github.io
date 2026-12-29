// The rules of the exam, with nothing about the page in it. app.js uses these.

export const DAY = 24 * 60 * 60 * 1000;

export function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Today as YYYY-MM-DD in the visitor's own time zone. These sort as text.
export function dayString(time = Date.now(), addDays = 0) {
  const d = new Date(time);
  d.setDate(d.getDate() + addDays);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

// All or nothing: the picked options must be exactly the correct ones.
export function isRight(question, picked) {
  return picked.length === question.correct.length &&
    picked.every((id) => question.correct.includes(id));
}

// How many questions each area gets in a mock exam. Every area gets one, the
// rest is divided by weight, and no area gets more than it has.
export function divide(areas, total) {
  const usable = areas.filter((a) => a.available > 0);
  const share = Object.fromEntries(usable.map((a) => [a.slug, 0]));
  const byWeight = [...usable].sort((a, b) => b.weight - a.weight || (a.slug < b.slug ? -1 : 1));
  for (const a of byWeight.slice(0, total)) share[a.slug] = 1;

  let left = total - Math.min(total, usable.length);
  let room = usable;
  while (left > 0 && room.length) {
    const weights = room.reduce((sum, a) => sum + a.weight, 0);
    const pool = left;
    const parts = room.map((a) => ({ a, exact: (pool * a.weight) / weights }));
    for (const { a, exact } of parts) {
      const take = Math.min(Math.floor(exact), a.available - share[a.slug]);
      share[a.slug] += take;
      left -= take;
    }
    // What rounding left over goes to the largest remainders.
    parts.sort((x, y) => (y.exact % 1) - (x.exact % 1) || y.a.weight - x.a.weight ||
      (x.a.slug < y.a.slug ? -1 : 1));
    for (const { a } of parts) {
      if (left > 0 && share[a.slug] < a.available) { share[a.slug]++; left--; }
    }
    room = usable.filter((a) => share[a.slug] < a.available);
  }
  return share;
}

// Never seen first, then longest ago; ties in random order.
export function pickLeastSeen(questions, seen, count) {
  return shuffle(questions)
    .sort((a, b) => (seen[a.id] ?? 0) - (seen[b.id] ?? 0))
    .slice(0, count);
}

// My mistakes. A wrong answer puts a question on the list, and three right ones
// take it off. The days are only a suggestion for when to repeat it: 1, then 3,
// then 7 days apart. A right answer counts whenever it is given.
export const REVIEW_DAYS = [1, 3, 7];

export function afterAnswer(entry, right, now = Date.now()) {
  if (!right) return { days: 0, due: dayString(now, REVIEW_DAYS[0]) };
  if (!entry) return null;                                // was not on the list
  const days = entry.days + 1;                            // right answers so far
  if (days >= REVIEW_DAYS.length) return null;            // learned: off the list
  return { days, due: dayString(now, REVIEW_DAYS[days]) };
}

export function score(items, questions) {
  const areas = {};
  let right = 0;
  for (const item of items) {
    const q = questions[item.id];
    const area = (areas[q.area] ??= { right: 0, total: 0 });
    area.total++;
    if (isRight(q, item.picked)) { area.right++; right++; }
  }
  const total = items.length;
  return { right, total, percent: total ? Math.round((100 * right) / total) : 0, areas };
}
