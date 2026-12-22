import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Dumbbell, Target, Flag } from "lucide-react";
import Layout from "../components/Layout";
import IconTile from "../components/IconTile";
import DemoLoop from "../components/DemoLoop";
import StreakCard from "../components/StreakCard";
import PromptList from "../components/home/PromptList";
import { buildPrompts, consistencyHeadline, consistencyPill, isConsistencyChallenge, type ClubHeadline } from "../lib/prompts";
import { Marked } from "../components/brand/Wordmark";
import { getChallengeLeaderboard, getCompetitions } from "../lib/api";
import { ChallengeLeaderboard, Competition } from "../lib/types";
import { useIsOwner } from "../hooks/useIsOwner";
import { visibleChallenges } from "../lib/owner";
import { getUserId } from "../lib/identity";
import WeekSheet from "../components/challenge/WeekSheet";
import { useToast } from "../components/ui/use-toast";
import { buildWeekSheet, clubEndedRecently, decideAutoSheet, readSheetSeen, writeSheetSeen } from "../lib/weekSheet";

const LIFT_VERTICAL = {
    to: "/lift",
    icon: <Dumbbell className="w-5 h-5" />,
    title: "Lift",
    description: "Per-rep grades on squat, bench, deadlift & curls.",
};
const SPORT_VERTICALS = [
  {
    to: "/bowl",
    icon: <Target className="w-5 h-5" />,
    title: "Bowl",
    description: "Ball trajectory, entry board & pocket impact.",
  },
  {
    to: "/golf",
    icon: <Flag className="w-5 h-5" />,
    title: "Golf",
    description: "Snap a scorecard, get your handicap.",
  },
];

const readUserId = (): string | null => {
  try {
    return getUserId();
  } catch {
    return null;
  }
};

interface HomeSheet {
  club: Competition;
  board: ChallengeLeaderboard;
  week: number;
  turn: number;
}

const Index = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [sheet, setSheet] = useState<HomeSheet | null>(null);
  const [open, setOpen] = useState<Competition[]>([]);
  const [pills, setPills] = useState<Record<string, string>>({});
  const [headlines, setHeadlines] = useState<Record<string, ClubHeadline>>({});
  const userId = readUserId();
  const returning = Boolean(userId);
  const isOwner = useIsOwner();
  const verticalList = isOwner ? [LIFT_VERTICAL, ...SPORT_VERTICALS] : [LIFT_VERTICAL];

  useEffect(() => {
    let cancelled = false;
    getCompetitions()
      .then((comps) => {
        if (cancelled) return;
        const ongoing = comps.filter((c) => c.status === "ongoing");
        setOpen(ongoing);
        if (!userId) return;
        const now = Date.now();
        const justEnded = comps.filter(
          (c) => isConsistencyChallenge(c) && c.status === "completed" && clubEndedRecently(c.registrationDeadline, now),
        );
        const offerSheet = (c: Competition, board: ChallengeLeaderboard) => {
          const d = decideAutoSheet({ board, userId, seen: readSheetSeen(window.localStorage, c.id, userId), now: Date.now() });
          if (d.kind === "show") setSheet((prev) => prev ?? { club: c, board, week: d.week, turn: d.turn });
          else if (d.kind === "silent") writeSheetSeen(window.localStorage, c.id, userId, d.turn);
        };
        justEnded.forEach((c) => {
          getChallengeLeaderboard(c.id)
            .then((board) => {
              if (!cancelled) offerSheet(c, board);
            })
            .catch(() => {});
        });
        ongoing.filter(isConsistencyChallenge).forEach((c) => {
          getChallengeLeaderboard(c.id)
            .then((board) => {
              if (cancelled) return;
              offerSheet(c, board);
              const pill = consistencyPill(board, userId);
              if (pill) setPills((prev) => ({ ...prev, [c.id]: pill }));
              const headline = consistencyHeadline(board, userId);
              if (headline) setHeadlines((prev) => ({ ...prev, [c.id]: headline }));
            })
            .catch(() => {}); // non-fatal: the row keeps its plain pill
        });
      })
      .catch(() => {}); // non-fatal: strip simply stays hidden
    return () => {
      cancelled = true;
    };
  }, []);

  const verticals = (
    <section
      aria-label="Verticals"
      className={`grid grid-cols-1 gap-3.5 ${verticalList.length > 1 ? "sm:grid-cols-3" : "max-w-sm mx-auto w-full"}`}
    >
      {verticalList.map((v) => (
        <IconTile key={v.to} {...v} />
      ))}
    </section>
  );

  const clubHeadline = open.filter(isConsistencyChallenge).map((c) => headlines[c.id]).find(Boolean);

  const todo = <PromptList prompts={buildPrompts(visibleChallenges(open, isOwner), pills, { sports: isOwner })} userId={userId} />;

  const sheetView = sheet
    ? buildWeekSheet({ board: sheet.board, week: sheet.week, userId, competitionName: sheet.club.title })
    : null;

  return (
    <Layout>
      {sheet && sheetView && userId && (
        <WeekSheet
          view={sheetView}
          competitionId={sheet.club.id}
          onClose={() => setSheet(null)}
          onPrimary={() => {
            setSheet(null);
            if (sheetView.variant === "ended") navigate(`/challenges/${sheet.club.id}`);
          }}
          onShown={() => writeSheetSeen(window.localStorage, sheet.club.id, userId, sheet.turn)}
          onToast={(title) => toast({ title })}
        />
      )}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
        className="max-w-2xl mx-auto text-center flex flex-col gap-14 py-10 md:py-10 max-md:pt-4"
      >
        {!returning && (
          <section aria-label="Pitch">
            <h1 className="text-3xl md:text-4xl font-bold leading-tight mb-3 text-balance">
              {isOwner ? "AI analysis of your lift, bowl, or round — in minutes." : "AI analysis of your lift — in minutes."}
            </h1>
            <p className="text-muted-foreground max-w-md mx-auto">
              Upload a video or snap a photo and get annotated feedback. No signup — just your email.
            </p>
          </section>
        )}

        {returning &&
          (clubHeadline ? (
            <div className="flex flex-col gap-6">
              <div>
                <h1 data-testid="club-headline" className="font-display font-black text-[40px] leading-[1.05] text-balance">
                  <Marked text={clubHeadline.title} />
                </h1>
                <p data-testid="club-headline-detail" className="text-sm text-muted-foreground mt-2">
                  {clubHeadline.detail}
                </p>
              </div>
              {todo}
            </div>
          ) : (
            todo
          ))}

        <section aria-label="Your streak">
          <StreakCard />
        </section>

        {!returning && (
          <>
            <section aria-label="Analysis demo">
              <DemoLoop liftOnly={!isOwner} />
            </section>
            {verticals}
            {todo}
          </>
        )}
      </motion.div>
    </Layout>
  );
};

export default Index;
