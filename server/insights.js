/* What the leaderboard uploads say about members: who to congratulate and who
   to get back in touch with. */

const DAY_MS = 24 * 60 * 60 * 1000;
const CLOSE_VISITS = 3;
const QUIET_DAYS = 14;
const QUIET_MIN_VISITS = 10;
const QUIET_SHOWN = 30;

const nameOf = (m) => `${m.firstName} ${m.lastName}`.trim();

// Pairs members with their earlier entry by full name. Two members can share a
// name, so each name keeps a list. `gone` is whoever is left without a match.
function matchMembers(current, previous) {
  const waiting = new Map();
  for (const member of previous) {
    const key = nameOf(member).toLowerCase();
    if (!waiting.has(key)) waiting.set(key, []);
    waiting.get(key).push(member);
  }
  const pairs = current.map((member) => ({
    member,
    before: waiting.get(nameOf(member).toLowerCase())?.shift(),
  }));
  return { pairs, gone: [...waiting.values()].flat() };
}

// What an upload would change, shown before it's saved.
export function compareMembers(current, incoming) {
  const { pairs, gone } = matchMembers(incoming, current);
  const result = { unchanged: 0, changed: 0, added: [], removed: [], decreased: [] };
  for (const { member, before } of pairs) {
    const name = nameOf(member);
    if (!before) result.added.push({ name, visits: member.visits });
    else if (before.visits === member.visits) result.unchanged += 1;
    else {
      result.changed += 1;
      if (member.visits < before.visits) {
        result.decreased.push({ name, from: before.visits, to: member.visits });
      }
    }
  }
  result.removed = gone.map((m) => ({ name: nameOf(m), visits: m.visits }));
  return result;
}

export function memberInsights(store) {
  const [latest, previous, ...older] = store.listUploads();
  if (!latest) return null;

  const members = store.getMembers(latest.id);
  const { gold, silver, bronze } = store.getSettings();
  const milestones = [bronze, silver, gold];
  const describe = (m, extra) => ({
    id: m.id,
    firstName: m.firstName,
    lastName: m.lastName,
    visits: m.visits,
    ...extra,
  });

  const close = members
    .map((m) => describe(m, { milestone: milestones.find((visits) => visits > m.visits) }))
    .filter((m) => m.milestone - m.visits <= CLOSE_VISITS)
    .sort((a, b) => b.milestone - a.milestone || b.visits - a.visits);

  let changes = null;
  if (previous) {
    const { pairs } = matchMembers(members, store.getMembers(previous.id));
    const returning = pairs.filter(({ before }) => before);
    changes = {
      since: previous.uploadedAt,
      visits: returning.reduce(
        (sum, { member, before }) => sum + Math.max(0, member.visits - before.visits),
        0,
      ),
      newMembers: pairs.length - returning.length,
      reached: returning
        .map(({ member, before }) =>
          describe(member, {
            milestone: milestones.findLast((v) => before.visits < v && v <= member.visits),
          }),
        )
        .filter((m) => m.milestone)
        .sort((a, b) => b.milestone - a.milestone),
    };
  }

  // Regulars whose count hasn't moved for at least two weeks.
  const compareWith = [previous, ...older].find(
    (upload) => upload && upload.uploadedAt <= latest.uploadedAt - QUIET_DAYS * DAY_MS,
  );
  let quiet = null;
  if (compareWith) {
    const { pairs } = matchMembers(members, store.getMembers(compareWith.id));
    const all = pairs.filter(
      ({ member, before }) =>
        before && before.visits === member.visits && member.visits >= QUIET_MIN_VISITS,
    );
    quiet = {
      since: compareWith.uploadedAt,
      count: all.length,
      members: all.slice(0, QUIET_SHOWN).map(({ member }) => describe(member)),
    };
  }

  return { uploadedAt: latest.uploadedAt, members: members.length, close, changes, quiet };
}
