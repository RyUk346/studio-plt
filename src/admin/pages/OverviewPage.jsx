import { useNavigate } from "react-router-dom";
import { SHOW_ON } from "../../../server/messageOptions";
import useNow from "../../hooks/useNow";
import { formatTime } from "../../utils/date";
import { formatUkRange, toUkInput } from "../../utils/ukTime";
import MessagePreview, { ScreenList } from "../MessagePreview";
import { congratulation, currentOn } from "../messageDraft";
import { Badge, Button, EmptyState, PageHeader, Panel } from "../ui";

const DAY_MS = 24 * 60 * 60 * 1000;

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "short",
});
const weekday = (ms) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "long" }).format(ms);

const minutesOf = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

// Today's classes that aren't over yet, by the studio's clock.
function classesLeftToday(routine, now) {
  const minute = minutesOf(toUkInput(now).slice(11));
  return routine
    .filter((c) => c.dayOfWeek === weekday(now))
    .map((c) => ({ ...c, start: minutesOf(c.startTime) }))
    .filter((c) => c.start + c.duration > minute)
    .map((c) => ({ ...c, live: c.start <= minute }))
    .sort((a, b) => a.start - b.start);
}

function Stat({ value, label }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-5 py-4">
      <p className="text-2xl font-semibold text-ink tabular-nums">{value}</p>
      <p className="mt-0.5 text-[13px] text-muted">{label}</p>
    </div>
  );
}

function MemberList({ members, detail, action, empty }) {
  if (!members.length) return <EmptyState>{empty}</EmptyState>;
  return (
    <ul className="-mx-2 max-h-80 divide-y divide-line overflow-y-auto">
      {members.map((member) => (
        <li key={member.id} className="flex items-center gap-3 px-2 py-2 text-sm">
          <span className="min-w-0 flex-1 break-words text-ink">
            {member.firstName} {member.lastName}
          </span>
          <span className="text-[13px] text-muted">{detail(member)}</span>
          {action?.(member)}
        </li>
      ))}
    </ul>
  );
}

export default function OverviewPage({ user, messages, routine, insights, clockSkew }) {
  const now = useNow(10_000) + clockSkew;
  const navigate = useNavigate();
  const isShowing = messages.some((m) => m.from <= now && m.to > now);
  const next = messages.findLast((m) => m.from > now);
  const classes = classesLeftToday(routine, now);
  const { changes, close = [], quiet } = insights ?? {};
  const daysOld = insights ? Math.floor((now - insights.uploadedAt) / DAY_MS) : null;

  const congratulate = (member) => (
    <Button
      size="sm"
      onClick={() => navigate("/Admin/messages", { state: { draft: congratulation(member) } })}
    >
      Congratulate
    </Button>
  );

  return (
    <>
      <PageHeader
        title={`Hello, ${user.name.split(" ")[0]}`}
        description="What’s on the screens, and which members to talk to."
      />
      <div className="space-y-5">
        <Panel
          title="On the screens now"
          actions={
            <Button size="sm" onClick={() => navigate("/Admin/messages")}>
              {isShowing ? "Manage messages" : "Write a message"}
            </Button>
          }
        >
          <ScreenList
            render={(screen) => {
              const current = currentOn(messages, screen, now);
              if (!current) return <EmptyState>No message is showing.</EmptyState>;
              return (
                <>
                  <MessagePreview message={current} screen={screen} now={now} />
                  <p className="mt-2 text-[13px] text-muted">
                    {formatUkRange(current.from, current.to)}
                  </p>
                </>
              );
            }}
          />
          {next && (
            <p className="mt-3 text-[13px] text-muted">
              Next message ({SHOW_ON[next.screen]}): {formatUkRange(next.from, next.to)}
            </p>
          )}
        </Panel>

        {insights && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat value={insights.members} label="Members" />
            <Stat
              value={changes ? changes.visits : "–"}
              label={changes ? `Visits since ${dateFormat.format(changes.since)}` : "New visits"}
            />
            <Stat value={changes ? changes.newMembers : "–"} label="New members" />
            <Stat
              value={daysOld === 0 ? "Today" : `${daysOld} ${daysOld === 1 ? "day" : "days"} ago`}
              label="Visit counts updated"
            />
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Rest of today’s classes">
            {classes.length ? (
              <ul className="-mx-2 max-h-80 divide-y divide-line overflow-y-auto">
                {classes.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-2 py-2 text-sm">
                    <span className="w-18 font-medium text-ink tabular-nums">
                      {formatTime(`2000-01-01T${c.startTime}`)}
                    </span>
                    <span className="min-w-0 flex-1 text-ink">
                      {c.className}
                      {c.instructor && <span className="text-muted"> with {c.instructor}</span>}
                    </span>
                    {c.live && <Badge tone="success">Now</Badge>}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState>No more classes today.</EmptyState>
            )}
          </Panel>

          <Panel
            title="Just reached a milestone"
            description={
              changes ? `Since the upload on ${dateFormat.format(changes.since)}.` : undefined
            }
          >
            <MemberList
              members={changes?.reached ?? []}
              detail={(m) => `${m.milestone} visits`}
              action={congratulate}
              empty={
                changes ? "Nobody since the last upload." : "Shows after the next leaderboard upload."
              }
            />
          </Panel>

          <Panel title="Nearly there" description="Within 3 visits of the next milestone.">
            <MemberList
              members={close}
              detail={(m) => `${m.milestone - m.visits} to go to ${m.milestone}`}
              empty="Nobody is close right now."
            />
          </Panel>

          <Panel
            title={quiet?.count ? `Missed lately (${quiet.count})` : "Missed lately"}
            description={
              quiet
                ? `Regulars with no visits counted since ${dateFormat.format(quiet.since)}. A quick message could bring them back.`
                : undefined
            }
          >
            <MemberList
              members={quiet?.members ?? []}
              detail={(m) => `${m.visits} visits`}
              empty={
                quiet
                  ? "Every regular has been in."
                  : "Shows once there are uploads at least two weeks apart."
              }
            />
          </Panel>
        </div>
      </div>
    </>
  );
}
