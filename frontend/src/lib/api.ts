import axios from "axios";
import { API_URL } from '../config';
import {
  Competition,
  Participant,
  Challenge,
  ChallengeLeaderboard,
  LiftingResult,
  GolfCourse,
  GolfCourseSearchResult,
  GolfCreateCourseRequest,
  GolfHandicapHistoryRange,
  GolfHandicapHistoryResponse,
  GolfRoundDetailResponse,
  GolfRoundListResponse,
  GolfScoresUpdateRequest,
  GolfScoresUpdateResponse,
  BowlingResult,
  Recount,
  AdminRecount,
  LiftingReport,
  ChallengeLeaderboardRow,
} from './types';

// Collection of default challenge images for variety
const defaultChallengeImages = [
  'https://images.unsplash.com/photo-1571902943202-507ec2618e8f?w=800&auto=format&fit=crop&q=60', // Gym interior
  'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=800&auto=format&fit=crop&q=60', // Weight room
  'https://images.unsplash.com/photo-1526506118085-60ce8714f8c5?w=800&auto=format&fit=crop&q=60', // Man deadlifting
  'https://images.unsplash.com/photo-1583454110551-21f2fa2afe61?w=800&auto=format&fit=crop&q=60', // Weights close-up
  'https://images.unsplash.com/photo-1605296867304-46d5465a13f1?w=800&auto=format&fit=crop&q=60', // Barbell on floor
];

// Function to get a consistent default image based on challenge ID
export const getDefaultChallengeImage = (id: string | number): string => {
  const idNum = typeof id === 'string' ? parseInt(id, 10) || 0 : id;
  const index = idNum % defaultChallengeImages.length;
  return defaultChallengeImages[index];
};

// Collection of Ghibli-style avatar URLs from a reliable CDN
const ghibliAvatars = [
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/54.png', // Psyduck (yellow)
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/39.png', // Jigglypuff (pink)
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png', // Pikachu (yellow)
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/7.png',  // Squirtle (blue)
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/133.png', // Eevee (brown)
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/94.png', // Gengar (purple)
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/143.png', // Snorlax (blue)
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/6.png'  // Charizard (orange)
];

// Function to get a consistent avatar based on user ID
export const getGhibliAvatar = (id: string | number): string => {
  const idString = id.toString();
  // Use the last character of the ID to get a consistent avatar for the same user
  const index = parseInt(idString.charAt(idString.length - 1), 10) % ghibliAvatars.length;
  return ghibliAvatars[index];
};

// Golf-feature avatars — uses DiceBear avataaars seeded by golfer name so
// two uploads of the same TOM/CHRIS share an avatar. Known names get hand-
// tuned presets; everyone else falls back to a stable seed-only avatar.
const AVATAAARS = "https://api.dicebear.com/7.x/avataaars/svg";
const KNOWN_GOLFER_AVATARS: Record<string, string> = {
  tom: `${AVATAAARS}?seed=tom-asian-guy&skinColor=fd9841&topType=shortHairShortFlat&hairColor=2c1b18&eyeType=squint&eyebrowType=default&mouthType=smile&clotheType=hoodie&clotheColor=3c4f5c`,
  chris: `${AVATAAARS}?seed=chris-white-dude&skinColor=edb98a&topType=shortHairShortCurly&hairColor=a55728&eyeType=default&eyebrowType=defaultNatural&mouthType=default&facialHairType=beardMedium&facialHairColor=a55728&clotheType=collarSweater&clotheColor=262e33`,
};

export const getGolfAvatar = (
  name?: string | null,
  fallbackId?: string | number,
): string => {
  const key = (name ?? "").trim().toLowerCase();
  if (key && KNOWN_GOLFER_AVATARS[key]) return KNOWN_GOLFER_AVATARS[key];
  const seed = encodeURIComponent(key || (fallbackId ?? "golfer").toString());
  return `${AVATAAARS}?seed=${seed}`;
};

// Transform backend data to frontend Competition type
export const transformCompetitionData = (backendData: any): Competition => {
  return {
    id: backendData.id,
    title: backendData.name,
    date: backendData.start_date,
    registrationDeadline: backendData.end_date,
    location: backendData.location || '',
    description: backendData.description || '',
    image: backendData.image || getDefaultChallengeImage(backendData.id),
    status: determineStatus(backendData.start_date, backendData.end_date),
    categories: getCategoriesFromMetadata(backendData),
    ...getModeFromMetadata(backendData),
    participants: [],
    prizePool: {
      first: 1000,
      second: 500,
      third: 250,
      total: 1750
    }
  };
};

// 'M' → ['Men'], 'F' → ['Women'], anything else (e.g. 'MF', 'all', missing) → both.
function genderToCategories(gender: string | null | undefined): string[] {
  if (gender === 'F') return ['Women'];
  if (gender === 'M') return ['Men'];
  return ['Men', 'Women'];
}

// Get competition categories from metadata
const getCategoriesFromMetadata = (data: any) => {
  if (data.lifttypes || data.weightclasses || data.gender) {
    return [
      ...(data.lifttypes || []),
      ...(data.weightclasses || []),
      ...genderToCategories(data.gender),
    ];
  } else if (data.description && data.description.includes(' - ')) {
    try {
      // Extract the JSON part from the description
      const metadataString = data.description.split(' - ')[1];
      const metadata = JSON.parse(metadataString);

      // Add categories from metadata
      return [
        ...(metadata.lifttypes || []),
        ...(metadata.weightclasses || []),
        ...genderToCategories(metadata.gender),
      ];
    } catch (err) {
      console.warn('Failed to parse competition metadata from description', err);
      return ['Powerlifting', 'Open'];
    }
  }
  return ['Powerlifting', 'Open'];
};

// mode/rules ride in the same description metadata blob as lifttypes.
interface ModeSource {
  mode?: unknown;
  rules?: unknown;
  description?: unknown;
}

export const getModeFromMetadata = (data: ModeSource): Pick<Competition, "mode" | "rules"> => {
  let source: ModeSource = data;
  if (!data.mode && typeof data.description === "string" && data.description.includes(" - ")) {
    try {
      source = JSON.parse(data.description.split(" - ")[1]) as ModeSource;
    } catch {
      return {};
    }
  }
  const out: Pick<Competition, "mode" | "rules"> = {};
  if (typeof source?.mode === "string") out.mode = source.mode;
  if (source?.rules && typeof source.rules === "object") out.rules = source.rules as Competition["rules"];
  return out;
};

// Get competition status based on dates
export const determineStatus = (startDate: string, endDate: string): "upcoming" | "ongoing" | "completed" => {
  const now = new Date();
  const start = new Date(startDate);
  const end = new Date(endDate);

  if (now < start) return "upcoming";
  if (now > end) return "completed";
  return "ongoing";
};

// API Functions
export const getCompetitions = async (): Promise<Competition[]> => {
  try {
    const response = await axios.get(`${API_URL}/competitions`);
    const competitions = response.data.competitions || [];
    
    return await Promise.all(
      competitions.map(async (comp: any) => {
        const competition = transformCompetitionData(comp);
        
        // Get participants for each competition
        try {
          const participantsResponse = await axios.get(`${API_URL}/competitions/${comp.id}/participants`);
          competition.participants = participantsResponse.data.participants || [];
        } catch (error) {
          console.error(`Error fetching participants for competition ${comp.id}:`, error);
          competition.participants = [];
        }
        
        return competition;
      })
    );
  } catch (error) {
    console.error('Error fetching competitions:', error);
    return [];
  }
};

export const getCompetitionById = async (id: string): Promise<Competition | null> => {
  try {
    const [competitionResponse, participantsResponse, liftsResponse] = await Promise.all([
      axios.get(`${API_URL}/competitions/${id}`),
      axios.get(`${API_URL}/competitions/${id}/participants`),
      axios.get(`${API_URL}/competitions/${id}/lifts`)
    ]);
    
    const backendData = competitionResponse.data.competition;
    const participantsData = participantsResponse.data.participants || [];
    const liftsData = liftsResponse.data.lifts || [];
    
    // Transform data to match frontend types
    const competition = transformCompetitionData(backendData);
    
    // Process participants with their attempts
    competition.participants = participantsData.map((participant: any) => {
      // Get all lifts for this participant
      const participantLifts = liftsData.filter(
        (lift: any) => lift.participant_id === participant.id
      );
      
      // Group lifts by type (squat, bench, deadlift)
      const attempts: any = {
        squat: [],
        bench: [],
        deadlift: []
      };
      
      // Add all successful lifts to attempts
      participantLifts.forEach((lift: any) => {
        if (lift.status === 'success' && lift.lift_type in attempts) {
          attempts[lift.lift_type].push(lift.weight);
        }
      });
      
      // Calculate total weight (sum of highest successful attempts)
      const totalWeight = Object.values(attempts).reduce((total: number, lifts: any) => {
        return total + (lifts.length > 0 ? Math.max(...lifts) : 0);
      }, 0);
      
      return {
        id: participant.id,
        name: participant.name || 'Unknown Athlete',
        avatar: participant.avatar || getGhibliAvatar(participant.id),
        weightClass: participant.weight_class || 'Unknown',
        country: participant.country || 'Unknown',
        totalWeight,
        liftingDollars: participant.lifting_dollars || 0,
        attempts
      };
    });
    
    return competition;
  } catch (error) {
    console.error(`Error fetching competition ${id}:`, error);
    return null;
  }
};

// Get featured challenges for the home page
export const getFeaturedChallenges = async (limit = 2): Promise<Challenge[]> => {
  try {
    const response = await axios.get(`${API_URL}/competitions`);
    const dbChallenges = response.data.competitions || [];

    // Transform and take just the first few challenges for the featured section
    const transformedChallenges = dbChallenges
      .slice(0, limit)
      .map((challenge: any) => ({
        id: challenge.id,
        title: challenge.name,
        date: challenge.start_date,
        registrationDeadline: challenge.end_date,
        location: challenge.location || (challenge.description?.split(' - ')[0]) || '',
        description: challenge.description || '',
        image: challenge.image || getDefaultChallengeImage(challenge.id),
        status: determineStatus(challenge.start_date, challenge.end_date),
        categories: getCategoriesFromMetadata(challenge),
        participants: 0, // Will be updated when we get participant counts
        prizePool: {
          first: 1000,
          second: 500,
          third: 250,
          total: 1750
        }
      }));

    // Fetch participant counts for each challenge
    for (const challenge of transformedChallenges) {
      try {
        const participantsResponse = await axios.get(`${API_URL}/competitions/${challenge.id}/participants`);
        challenge.participants = (participantsResponse.data.participants || []).length;
      } catch (error) {
        console.error(`Error fetching participants for challenge ${challenge.id}:`, error);
      }
    }

    return transformedChallenges;
  } catch (error) {
    console.error("Error fetching featured challenges:", error);
    return [];
  }
};

// Normalize lift type to standard category
const normalizeLiftType = (liftType: string): string => {
  const type = liftType?.toLowerCase().trim() || '';
  if (type.includes('squat')) return 'squat';
  if (type.includes('bench')) return 'bench';
  if (type.includes('deadlift')) return 'deadlift';
  if (type.includes('curl') || type.includes('bicep')) return 'curl';
  if (type.includes('snatch')) return 'snatch';
  if (type.includes('clean')) return 'clean';
  return type;
};

// Get top lifts for each category with video links
export const getTopLifts = async (): Promise<Record<string, any[]>> => {
  try {
    // Fetch all competitions
    const competitionsResponse = await axios.get(`${API_URL}/competitions`);
    const competitions = competitionsResponse.data.competitions || [];

    // Collect all lifts with their competition and participant info
    const allLifts: any[] = [];

    for (const competition of competitions) {
      try {
        const [participantsResponse, liftsResponse] = await Promise.all([
          axios.get(`${API_URL}/competitions/${competition.id}/participants`),
          axios.get(`${API_URL}/competitions/${competition.id}/lifts`)
        ]);

        const participants = participantsResponse.data.participants || [];
        const lifts = liftsResponse.data.lifts || [];

        // Create a map of participant IDs to participant data
        const participantMap = new Map(
          participants.map((p: any) => [p.id, p])
        );

        // Add each lift with full context (include all lifts with videos)
        for (const lift of lifts) {
          if (lift.video_url) {
            const participant = participantMap.get(lift.participant_id);
            if (participant) {
              allLifts.push({
                id: participant.id,
                name: participant.name || 'Unknown Athlete',
                avatar: participant.avatar || getGhibliAvatar(participant.id),
                weightClass: participant.weight_class || 'Unknown',
                country: participant.country || 'Unknown',
                competitionId: competition.id,
                liftId: lift.id,
                liftType: normalizeLiftType(lift.lift_type),
                bestLift: parseFloat(lift.weight) || 0,
                videoUrl: lift.video_url
              });
            }
          }
        }
      } catch (error) {
        console.error(`Error fetching data for competition ${competition.id}:`, error);
      }
    }

    // Group by lift type and get top 3 for each category
    // Include categories that have lifts in the database
    const categories = ['squat', 'bench', 'deadlift', 'curl', 'snatch', 'clean'];
    const topLifts: Record<string, any[]> = {};

    for (const category of categories) {
      const liftsInCategory = allLifts
        .filter(lift => lift.liftType === category)
        .sort((a, b) => b.bestLift - a.bestLift)
        .slice(0, 3);

      // Only include categories that have lifts
      if (liftsInCategory.length > 0) {
        topLifts[category] = liftsInCategory;
      }
    }

    return topLifts;
  } catch (error) {
    console.error('Error fetching top lifts:', error);
    return { squat: [], bench: [], deadlift: [] };
  }
};

// Per-challenge leaderboard (podium + ranked table). Server ranks by the
// challenge's single metric; the frontend renders whatever it returns.
export async function getChallengeLeaderboard(id: string): Promise<ChallengeLeaderboard> {
  const response = await axios.get(`${API_URL}/competitions/${id}/leaderboard`);
  return response.data;
}

export const ANALYSIS_IN_PROGRESS = "Analysis already in progress";

export async function triggerLiftingAnalysis(attemptId: string): Promise<{ lifting_result_id: string; status: string; message?: string }> {
  const response = await axios.post(`${API_URL}/lifting/analyze/${attemptId}`);
  return response.data;
}

export interface LiftTypeChange {
  attempt_id: string;
  lift_type: string;
  status: "queued" | "unchanged";
}

/** Owner sets the lift type; re-queues analysis unless nothing changed. */
export async function changeLiftType(attemptId: string, liftType: string, userId: string): Promise<LiftTypeChange> {
  const response = await axios.post(`${API_URL}/attempts/${attemptId}/lift-type`, { lift_type: liftType, user_id: userId });
  return response.data;
}

/** Public view; pass the device's user id to get the owner view (claim, note, recount_eligible). */
export async function getLiftingResult(attemptId: string, userId?: string | null): Promise<LiftingResult> {
  const query = userId ? `?user_id=${encodeURIComponent(userId)}` : "";
  const response = await axios.get(`${API_URL}/lifting/result/${attemptId}${query}`);
  return response.data;
}

// ---------------------------------------------------------------------------
// Golf — Phase B nested Course/Tee/Round shapes.
// Contracts mirror backend/toms_gym/routes/golf_routes.py (commit e5500d6).
// ---------------------------------------------------------------------------

export async function fetchRound(roundId: string): Promise<GolfRoundDetailResponse> {
  const response = await axios.get(`${API_URL}/golf/round/${roundId}`);
  return response.data;
}

export async function fetchRounds(
  userId: string,
  options: { limit?: number; offset?: number } = {},
): Promise<GolfRoundListResponse> {
  const params = new URLSearchParams({ user_id: userId });
  if (options.limit !== undefined) params.set("limit", String(options.limit));
  if (options.offset !== undefined) params.set("offset", String(options.offset));
  const response = await axios.get(`${API_URL}/golf/rounds?${params.toString()}`);
  return response.data;
}

// T14 profile hub — a user's bowling attempts (GET /bowling/results?user_id=)
export async function fetchBowlingResultsByUser(
  userId: string,
): Promise<BowlingResult[]> {
  const response = await axios.get(
    `${API_URL}/bowling/results?user_id=${encodeURIComponent(userId)}`,
  );
  return Array.isArray(response.data) ? response.data : [];
}

export async function updateRoundScores(
  roundId: string,
  body: GolfScoresUpdateRequest,
): Promise<GolfScoresUpdateResponse> {
  const response = await axios.put(`${API_URL}/golf/round/${roundId}/scores`, body);
  return response.data;
}

export async function searchCourses(
  q: string,
  options: { near?: [number, number]; limit?: number } = {},
): Promise<GolfCourseSearchResult[]> {
  if (!q.trim()) return [];
  const params = new URLSearchParams({ q });
  if (options.near) params.set("near", `${options.near[0]},${options.near[1]}`);
  if (options.limit !== undefined) params.set("limit", String(options.limit));
  const response = await axios.get(`${API_URL}/golf/courses?${params.toString()}`);
  return response.data.courses || [];
}

export async function createCourse(
  body: GolfCreateCourseRequest,
): Promise<GolfCourse> {
  const response = await axios.post(`${API_URL}/golf/courses`, body);
  return response.data.course;
}

export async function getHandicapHistory(
  userId: string,
  range: GolfHandicapHistoryRange = "12m",
): Promise<GolfHandicapHistoryResponse> {
  const response = await axios.get(
    `${API_URL}/golf/users/${userId}/handicap/history?range=${range}`,
  );
  return response.data;
}

// ---------------------------------------------------------------------------
// Tickets — bug reports & feature requests.
// Mirrors backend/toms_gym/routes/ticket_routes.py.
// ---------------------------------------------------------------------------

export type TicketType = "bug" | "feature";
export type TicketStatus = "open" | "in_progress" | "closed";

export interface Ticket {
  id: string;
  type: TicketType;
  title: string;
  description: string;
  page_url: string | null;
  contact_email: string | null;
  user_id: string | null;
  status: TicketStatus;
  created_at: string;
  updated_at: string;
}

export interface CreateTicketInput {
  type: TicketType;
  title: string;
  description: string;
  page_url?: string;
  email?: string;
  user_id?: string;
}

export async function createTicket(
  input: CreateTicketInput,
): Promise<{ ticket_id: string }> {
  const response = await axios.post(`${API_URL}/tickets`, input);
  return response.data;
}

const ADMIN_TOKEN_KEY = "adminToken";

export function getAdminToken(): string | null {
  try {
    return localStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAdminToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token);
    else localStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // storage unavailable
  }
}

const adminHeaders = () => {
  const token = getAdminToken();
  return token ? { headers: { "X-Admin-Token": token } } : {};
};

export async function fetchTickets(
  filters: { status?: TicketStatus; type?: TicketType } = {},
): Promise<Ticket[]> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.type) params.set("type", filters.type);
  const query = params.toString();
  const response = await axios.get(
    `${API_URL}/tickets${query ? `?${query}` : ""}`,
    adminHeaders(),
  );
  return response.data.tickets || [];
}

// ---------------------------------------------------------------------------
// Recounts — second opinion on a lift analysis.
// Mirrors docs/superpowers/specs/2026-12-13-second-opinion-design.md section 5.4.
// ---------------------------------------------------------------------------

export async function askRecount(
  attemptId: string,
  body: { user_id: string; value: number; note?: string },
): Promise<{ recount: Recount }> {
  const response = await axios.post(`${API_URL}/attempts/${attemptId}/recount`, body);
  return response.data;
}

export type RecountListStatus = "open" | "decided" | "not_checked" | "all";

export async function fetchRecounts(
  filters: { status?: RecountListStatus; attemptId?: string; limit?: number } = {},
): Promise<AdminRecount[]> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.attemptId) params.set("attempt_id", filters.attemptId);
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  const query = params.toString();
  const response = await axios.get(`${API_URL}/recounts${query ? `?${query}` : ""}`, adminHeaders());
  return response.data.recounts || [];
}

export async function countRecount(id: string, value: number): Promise<AdminRecount> {
  const response = await axios.post(`${API_URL}/recounts/${id}/count`, { value }, adminHeaders());
  return response.data.recount ?? response.data;
}

export interface BoardEffect {
  finished_week?: boolean;
  before: ChallengeLeaderboardRow | null;
  after: ChallengeLeaderboardRow | null;
}

export interface RecountDecision {
  outcome?: "accepted" | "kept";
  applied?: number;
  recount: AdminRecount;
  result?: { report: LiftingReport };
  board_effect?: BoardEffect;
}

export async function decideRecount(
  id: string,
  body:
    | { decision: "accept"; final_value?: number; dry_run?: boolean; confirm_finished_week?: boolean }
    | { decision: "keep" },
): Promise<RecountDecision> {
  const response = await axios.put(`${API_URL}/recounts/${id}`, body, adminHeaders());
  return response.data;
}

export async function revertRecount(id: string): Promise<{ recount: AdminRecount }> {
  const response = await axios.post(`${API_URL}/recounts/${id}/revert`, {}, adminHeaders());
  return response.data;
}

export async function voidRecount(id: string, reason: string): Promise<{ recount: AdminRecount }> {
  const response = await axios.post(`${API_URL}/recounts/${id}/void`, { reason }, adminHeaders());
  return response.data;
}

export async function reopenRecount(id: string): Promise<{ recount: AdminRecount }> {
  const response = await axios.post(`${API_URL}/recounts/${id}/reopen`, {}, adminHeaders());
  return response.data;
}

export async function updateTicketStatus(
  id: string,
  status: TicketStatus,
): Promise<Ticket> {
  const response = await axios.put(
    `${API_URL}/tickets/${id}/status`,
    { status },
    adminHeaders(),
  );
  return response.data;
}

// ---------------------------------------------------------------------------
// Champions & achievements — challenge winners + avatar unlocks.
// Mirrors backend GET /champions and routes/achievement_routes.py.
// ---------------------------------------------------------------------------

export type ChampionMetric = "time" | "weight" | "reps" | "consistency";

export interface ChampionRunnerUp {
  name: string | null;
  user_id: string;
  score: number;
}

export interface Champion {
  user_id: string;
  name: string;
  competition_id: string;
  competition_name: string;
  metric: ChampionMetric;
  score: number;
  ended_on: string;
  attempt_id: string | null;
  /** Ranks 2–3 with a valued score (may be absent on older payloads). */
  runners_up?: ChampionRunnerUp[];
  /** Athletes with a valued score in the challenge. */
  field_size?: number;
  /** Winner minus runner-up, in metric units; null when unopposed. */
  margin?: number | null;
  winner_attempts?: number;
  /** ISO date of the winning attempt. */
  won_on?: string | null;
}

export async function fetchChampions(userId?: string): Promise<Champion[]> {
  const response = await axios.get(
    `${API_URL}/champions${userId ? `?user_id=${userId}` : ""}`,
  );
  return response.data.champions || [];
}

export interface UnlockedAvatar {
  key: string;
  url: string;
}

export interface LockedPack {
  key: string;
  title: string;
  emoji: string;
  hint: string;
}

export interface AchievementsResponse {
  ladder: { key: string; tier: number; title: string; emoji: string }[];
  earned: string[];
  /** Catalog keys resolved to URLs server-side. */
  avatars: UnlockedAvatar[];
  locked_packs: LockedPack[];
  avatar: string | null;
  next: { key: string; title: string; emoji: string; tier: number } | null;
}

export async function fetchAchievements(
  userId: string,
): Promise<AchievementsResponse> {
  const response = await axios.get(`${API_URL}/users/${userId}/achievements`);
  return response.data;
}

export async function setAvatar(
  userId: string,
  key: string,
): Promise<{ avatar: string; avatar_url: string }> {
  const response = await axios.put(`${API_URL}/users/${userId}/avatar`, { key });
  return response.data;
}

/** "4:35" for time boards (floored seconds), "120 kg" for weight boards. */
export const formatChampionScore = (
  metric: ChampionMetric,
  score: number,
): string => {
  if (metric === "time") {
    const total = Math.floor(score);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }
  if (metric === "reps") return `${Math.round(score)} reps`;
  if (metric === "consistency") return `${Number.isInteger(score) ? score : score.toFixed(1)} pts`;
  return `${score} kg`;
};

// ---------------------------------------------------------------------------
// Bowling score sheets — photograph a night-results or single-game screen,
// review the parse, then track insights. Mirrors backend
// routes/bowling_sheet_routes.py.
// ---------------------------------------------------------------------------

export type BowlingSheetType = "night" | "game";
export type BowlingSheetStatus = "parsed" | "failed" | "confirmed";

export interface BowlingSheetGame {
  id?: string;
  game_number: number;
  total_score: number | null;
  hdcp: number | null;
  frames: string[][] | null;
  computed_total: number | null;
  flagged: boolean;
  flag_reason: string | null;
  confidence: number | null;
  /** 1-based frames whose rolls the parser guessed from the running score alone. */
  inferred_frames?: number[];
}

export interface BowlingLinkedUser {
  id: string;
  name: string;
}

export interface BowlingSheetPlayer {
  name: string;
  games: BowlingSheetGame[];
  /** Where this name saved (confirmed) or last saved for this uploader (suggestion). */
  linked_user?: BowlingLinkedUser | null;
}

export interface BowlingSheet {
  sheet_id: string;
  sheet_type: BowlingSheetType;
  played_on: string;
  image_url: string | null;
  team_name: string | null;
  processing_status: BowlingSheetStatus;
  players: BowlingSheetPlayer[];
  flagged_count: number;
  error_message?: string | null;
}

export interface BowlingGameRow {
  id: string;
  sheet_id: string;
  played_on: string;
  game_number: number;
  total_score: number | null;
  hdcp: number | null;
  has_frames: boolean;
  flagged: boolean;
}

export interface BowlingGamesResponse {
  games: BowlingGameRow[];
  total: number;
  limit: number;
  offset: number;
}

export interface BowlingFrameStats {
  strike_pct: number;
  spare_pct: number;
  open_pct: number;
  first_ball_avg: number;
  single_pin_conversion: number;
  tenth_frame_avg: number;
  strike_by_frame: number[];
  clean_games: number;
  pins_left: number;
  frames_analyzed: number;
}

export interface BowlingTip {
  key: string;
  title: string;
  body: string;
  stat: string | null;
}

export interface BowlingSessionPoint {
  played_on: string;
  average: number;
  games: number;
}

export interface BowlingInsights {
  games: number;
  average: number;
  high: number;
  low: number;
  stdev: number;
  trend: { last5: number | null; prior: number | null; delta: number | null };
  slot_averages: Record<"1" | "2" | "3", number | null>;
  sessions: number;
  session_series: BowlingSessionPoint[];
  over_200: number;
  hdcp_latest: number | null;
  frame_stats: BowlingFrameStats | null;
  tips: BowlingTip[];
}

export interface BowlingSheetConfirmGame {
  game_number: number;
  total_score: number | null;
  hdcp?: number | null;
  frames?: string[][] | null;
}

/** "me" · "new" (passwordless profile for that name) · a profile id · null (don't save). */
export type BowlingSaveAs = "me" | "new" | string | null;

export interface BowlingSheetConfirmRequest {
  claim_player?: string | null;
  players: { name: string; save_as?: BowlingSaveAs; games: BowlingSheetConfirmGame[] }[];
}

export async function uploadBowlingSheet(form: FormData): Promise<BowlingSheet> {
  const response = await axios.post(`${API_URL}/bowling/scoresheet/upload`, form, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
}

export async function fetchBowlingSheet(id: string): Promise<BowlingSheet> {
  const response = await axios.get(`${API_URL}/bowling/scoresheet/${id}`);
  return response.data;
}

export async function confirmBowlingSheet(
  id: string,
  body: BowlingSheetConfirmRequest,
): Promise<BowlingSheet> {
  const response = await axios.put(`${API_URL}/bowling/scoresheet/${id}/confirm`, body);
  return response.data;
}

export async function deleteBowlingSheet(id: string): Promise<void> {
  await axios.delete(`${API_URL}/bowling/scoresheet/${id}`);
}

export async function fetchBowlingGames(
  userId: string,
  limit = 20,
  offset = 0,
): Promise<BowlingGamesResponse> {
  const params = new URLSearchParams({
    user_id: userId,
    limit: String(limit),
    offset: String(offset),
  });
  const response = await axios.get(`${API_URL}/bowling/games?${params.toString()}`);
  return response.data;
}

export async function fetchBowlingInsights(
  userId: string,
): Promise<BowlingInsights & { recent: BowlingGameRow[] }> {
  const response = await axios.get(
    `${API_URL}/bowling/insights/${encodeURIComponent(userId)}`,
  );
  return response.data;
}

export async function fetchUserActivity(userId: string): Promise<import("./streak").ActivityEntry[]> {
  const response = await axios.get(`${API_URL}/users/${userId}/activity`);
  return response.data.activity || [];
}
