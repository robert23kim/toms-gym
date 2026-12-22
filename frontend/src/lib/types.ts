export interface Competition {
  id: string;
  title: string;
  date: string;
  registrationDeadline: string;
  location: string;
  description: string;
  image: string;
  status: 'upcoming' | 'ongoing' | 'completed';
  categories: string[];
  /** "consistency" for The 100 Club; absent on every other challenge. */
  mode?: string;
  rules?: Partial<ConsistencyRules>;
  participants: Participant[];
  prizePool: {
    first: number;
    second: number;
    third: number;
    total: number;
  };
}

export interface Participant {
  id: string;
  name: string;
  avatar: string;
  weightClass: string;
  country: string;
  totalWeight?: number;
  liftingDollars: number;
  attempts?: {
    squat: number[];
    bench: number[];
    deadlift: number[];
  };
  lifts?: Lift[];
}

export interface Lift {
  id: string;
  participantId: string;
  competitionId: string;
  type: 'squat' | 'bench' | 'deadlift';
  weight: number;
  success: boolean;
  videoUrl: string;
  timestamp: string;
}

export interface StoreItem {
  id: string;
  name: string;
  description: string;
  price: number;
  image: string;
  category: 'gear' | 'supplements' | 'apparel' | 'accessories';
  inStock: boolean;
}

export interface Purchase {
  id: string;
  userId: string;
  itemId: string;
  date: string;
  price: number;
}

export interface Challenge {
  id: number | string;
  title: string;
  date: string;
  registrationDeadline: string;
  location: string;
  description: string;
  image?: string;
  status: "upcoming" | "ongoing" | "completed";
  categories: string[];
  lifttypes?: string[];
  mode?: string;
  rules?: Partial<ConsistencyRules>;
  participants: number;
  prizePool?: {
    first: number;
    second: number;
    third: number;
    total: number;
  };
}

export interface LaneEdges {
  top_left: [number, number];
  top_right: [number, number];
  bottom_left: [number, number];
  bottom_right: [number, number];
  left_edge_points?: [number, number][];
  right_edge_points?: [number, number][];
}

export interface BowlingResult {
  id: string;
  attempt_id: string;
  processing_status: 'queued' | 'processing' | 'completed' | 'failed';
  debug_video_url?: string;
  trajectory_png_url?: string;
  board_at_pins?: number;
  entry_board?: number;
  detection_rate?: number;
  processing_time_s?: number;
  error_message?: string;
  user_name?: string;
  user_email?: string;
  competition_id?: string | null;
  competition_name?: string | null;
  created_at?: string;
  lane_edges_auto?: LaneEdges;
  lane_edges_manual?: LaneEdges;
  frame_url?: string;
}

export interface MetricFeedback {
  key: string;
  label: string;
  value: number;
  unit: string;
  target: string;
  status: 'pass' | 'warn' | 'fail';
  description?: string;
  best_time_s?: number;
  worst_time_s?: number;
  clip_url?: string;
}

export interface RepMetrics {
  rep_number: number;
  elbow_angle_range: [number, number];
  tempo_ratio: number;
  elbow_drift_pct: number;
  body_sway_pct: number;
  momentum_score?: number;
  rom_score?: number;
  shoulder_flexion_avg?: number;
  form_grade: string;
  form_score: number;
  metrics?: MetricFeedback[];
  start_s?: number;
  peak_s?: number;
  end_s?: number;
}

export interface PlankPerSecond {
  t: number;
  state: string;
  body_line_deg: number;
  elbow_deg: number;
  form_score: number;
}

export interface LiftingReport {
  camera_view: string;
  active_arm: string;
  total_reps: number;
  overall_grade: string;
  overall_score: number;
  rep_metrics: RepMetrics[];
  insights: string[];
  lift_type?: string;

  // Plank-specific fields (only present when lift_type === 'plank').
  // The bicep_curl-style fields above are not meaningful for plank.
  total_in_plank_s?: number;
  longest_run_s?: number;
  overall_form_score?: number;
  plank_type?: 'forearm' | 'high' | 'transitioning';
  pose_detection_rate?: number;
  forearm_s?: number;
  high_s?: number;
  body_line_median_deg?: number;
  body_line_stdev_deg?: number;
  per_second?: PlankPerSecond[];
  /** Written by an accepted recount; absent on the engine's own report. */
  recount?: RecountProvenance | null;
}

export type RecountMetric = 'reps' | 'hold_s';
export type RecountStatus = 'open' | 'accepted' | 'kept' | 'unverifiable' | 'reverted' | 'void';
export type RecountReaderStatus = 'not_offered' | 'queued' | 'processing' | 'completed' | 'failed';

/** `report.recount`: the provenance key an accepted recount writes into the report. */
export interface RecountProvenance {
  recount_id: string;
  first_value: number;
  final_value: number;
  metric: RecountMetric;
  /** "admin", or "second_engine" when the second engine decided (section 12). */
  by: string;
  own: boolean;
  at: string;
  /** Engine revision when `by` is "second_engine". */
  revision?: string | null;
}

export interface RecountReader {
  status: RecountReaderStatus;
  value: number | null;
  annotated_video_url: string | null;
}

/** The `recount` object on GET /lifting/result; claim, note and reader only when the server reveals them. */
export interface Recount {
  id: string;
  attempt_id: string;
  metric: RecountMetric;
  status: RecountStatus;
  lapsed: boolean;
  machine_value: number;
  final_value: number | null;
  own: boolean;
  /** Present when `own`: the claimant (the admin) by name, for "Tom's own recount". */
  claimant_name?: string | null;
  decide_by: string;
  created_at: string;
  decided_at: string | null;
  /** Who decided: the admin by hand, or the second engine on its own (section 12). */
  decided_by?: 'admin' | 'second_engine' | null;
  claimed_value?: number | null;
  note?: string | null;
  reader?: RecountReader | null;
  /** Section 13.3: why a request was closed with no decision (owner view of a void row, and admin rows). */
  void_reason?: string | null;
}

/** A row of GET /recounts (admin). */
export interface AdminRecount extends Recount {
  athlete_name: string | null;
  lift_type: string | null;
  attempt_created_at: string | null;
  competition_id: string | null;
  result_path: string;
  video_available: boolean;
  week_finished: boolean;
  quiet_gaps: [number, number][];
  reviewer_value: number | null;
  reopened_at?: string | null;
  reverted_at?: string | null;
  void_reason?: string | null;
  /** Why the second engine was not offered the clip: "video_unavailable", "lift_not_measured", ... (admin only). */
  reader_reason?: string | null;
  /** Why the second engine's read failed or was refused (admin only). */
  reader_error?: string | null;
  /** Open rows after the admin's count: the clamped number an accept would apply. */
  will_apply?: number | null;
}

export interface LiftingResult {
  id: string;
  attempt_id: string;
  processing_status: 'queued' | 'processing' | 'completed' | 'failed';
  annotated_video_url?: string;
  summary_url?: string;
  report?: LiftingReport;
  processing_time_s?: number;
  error_message?: string;
  created_at?: string;
  updated_at?: string;
  /** Upload time of the attempt itself (ISO, with offset). */
  attempt_created_at?: string | null;
  lift_type?: string | null;
  lift_type_source?: "user" | "auto" | null;
  lift_type_confidence?: number | null;
  needs_lift_type?: boolean | null;
  /** True once the uploader's video was deleted after analysis; URLs are then null. */
  video_deleted?: boolean;
  delete_video_after_analysis?: boolean;
  /** Live (non-void) recount; null when none or hidden from this viewer. */
  recount?: Recount | null;
  /** Owner view only: whether a recount may be asked now. */
  recount_eligible?: boolean;
  recount_engine?: boolean;
  /** Owner view only: an ask now would be answered unverifiable at once (the lift is not one the reader is trusted on). */
  recount_unverifiable?: boolean;
}

export type CompetitionStatus = 'upcoming' | 'ongoing' | 'completed';

/** Ball annotation. x, y = contact point where ball touches lane surface. */
export interface BallAnnotation {
  x: number;
  y: number;
  radius: number;
}

export interface FrameMarkers {
  pin_hit?: number;
  breakpoint?: number;
  ball_down?: number;
  ball_off_deck?: number;
}

export interface VideoMetadata {
  fps: number;
  total_frames: number;
  width: number;
  height: number;
}

export interface Annotation {
  version: string;
  video_metadata: VideoMetadata;
  lane_edges?: LaneEdges;
  frame_lane_edges?: Record<string, LaneEdges>;
  frame_markers: FrameMarkers;
  ball_annotations: Record<string, BallAnnotation | null>;
}

export interface FrameData {
  frames_prefix: string;
  total_frames: number;
  fps: number;
  width: number;
  height: number;
}

/**
 * Golf API types — Phase B nested Course/Tee/Round shapes.
 * Mirrors backend `/golf/*` response contracts in
 * `backend/toms_gym/routes/golf_routes.py` (commit e5500d6).
 */

export interface GolfHole {
  hole_number: number;
  par: number;
  strokes: number | null;
  ocr_confidence: number | null;
  manually_corrected?: boolean;
  /** OCR checksum/strikeover suspicion — review UI highlights these. */
  flagged?: boolean;
}

/** Tee rating/slope read off the card's printed table by the grid parser. */
export interface GolfDetectedTee {
  name: string;
  rating: number;
  slope: number;
}

export interface GolfDetectedPlayer {
  name: string;
  holes: GolfHole[];
}

export type GolfCourseStatus = "verified" | "pending";

export interface GolfCourse {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  holes: number;
  status: GolfCourseStatus;
}

export interface GolfTee {
  id: string | null;
  name: string | null;
  color_hex: string | null;
  rating_18: number | null;
  slope_18: number | null;
  rating_9_front: number | null;
  slope_9_front: number | null;
  rating_9_back: number | null;
  slope_9_back: number | null;
  yardage: number | null;
  par: number | null;
  hole_pars: number[] | null;
  hole_yardages: number[] | null;
  hole_handicaps: number[] | null;
}

export type GolfProcessingStatus =
  | "pending"
  | "ocr_complete"
  | "confirmed"
  | "failed";

export interface GolfRoundDetail {
  id: string;
  user_id: string;
  played_on: string | null;
  holes: number;
  course: GolfCourse | null;
  tee: GolfTee;
  hole_scores: GolfHole[];
  scores: number[] | null;
  total_score: number | null;
  front_nine: number | null;
  back_nine: number | null;
  score_differential: number | null;
  scorecard_image_url: string | null;
  ocr_confidence: number | null;
  processing_status: GolfProcessingStatus;
  needs_tee: boolean;
  needs_course?: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export type GolfRoundListItem = GolfRoundDetail;

export interface GolfRoundDetailResponse {
  round: GolfRoundDetail;
  detected_players: GolfDetectedPlayer[];
  detected_tees?: GolfDetectedTee[];
  needs_tee?: boolean;
  needs_course?: boolean;
}

export interface GolfRoundListResponse {
  rounds: GolfRoundListItem[];
  handicap_index: number | null;
  rounds_used: number;
}

export interface GolfScoresUpdateRequest {
  user_id: string;
  holes: Array<{ hole_number: number; par: number; strokes: number }>;
}

export interface GolfScoresUpdateResponse {
  round_id: string;
  user_id: string;
  adjusted_gross_score: number;
  total_score: number;
  score_differential: number | null;
  processing_status: GolfProcessingStatus;
  handicap_index: number | null;
}

export interface GolfHandicap {
  user_id: string;
  handicap_index: number | null;
  rounds_used: number;
  differentials_used: number[];
  created_at: string | null;
}

export type GolfHandicapHistoryRange = "6m" | "12m" | "24m" | "all";

export interface GolfHandicapHistoryPoint {
  handicap_index: number | null;
  rounds_used: number;
  created_at: string | null;
}

export interface GolfHandicapHistoryResponse {
  history: GolfHandicapHistoryPoint[];
  range: GolfHandicapHistoryRange;
}

export interface GolfCourseSearchResult {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  holes: number;
  status: GolfCourseStatus;
  similarity?: number;
  distance_km?: number;
}

export interface GolfCreateCourseRequest {
  name: string;
  city?: string;
  state?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  holes?: 9 | 18;
  user_id?: string;
}

/**
 * Per-challenge leaderboard — mirrors
 * `GET /competitions/<id>/leaderboard` in
 * `backend/toms_gym/routes/competition_routes.py` +
 * `backend/toms_gym/services/challenge_leaderboard.py`.
 */
export type ChallengeMetric = "time" | "weight" | "reps" | "consistency";

export interface ConsistencyRules {
  base_quota: number;
  ramp: number;
  weeks: number;
  quota_bonus: number;
  type_bonus: number;
  plank_seconds_per_lift: number;
  tz: string;
  /** Monday of week 1, YYYY-MM-DD. */
  week_start: string;
}

export interface ConsistencyLeader {
  user_id: string;
  name: string | null;
  amount: number;
}

export type ConsistencyStatus = "upcoming" | "live" | "ended";

export interface ConsistencyBlock {
  rules: ConsistencyRules;
  status: ConsistencyStatus;
  /** 1-based week in progress; 0 before week_start; weeks+1 after the end. */
  week_index: number;
  weeks_total: number;
  week_start: string;
  week_end: string;
  /** Whole days left in the week in progress (Sunday counts as 1); 0 outside. */
  days_left: number;
  /** Provisional leaders of the week in progress; types nobody has done are absent. */
  type_leaders: Record<string, ConsistencyLeader[]>;
}

export interface ConsistencyThisWeek {
  index: number;
  quota: number;
  lifts: number;
  met: boolean;
  /** Attempts this week still waiting on analysis. */
  pending: number;
  by_type: Record<string, number>;
  plank_seconds: number;
  /** Types the athlete leads this week (provisional, not yet in the score). */
  leading: string[];
}

export interface ConsistencyWeek {
  index: number;
  start: string;
  quota: number;
  lifts: number;
  met: boolean;
  points: number;
  bonuses: string[];
  by_type: Record<string, number>;
  plank_seconds: number;
  pending: number;
}

export interface ChallengeLeaderboardHistoryPoint {
  /** held seconds (time) or weight_kg (weight). */
  score: number;
  date: string | null;
  /** consistency only: upload instant, UTC ISO with seconds. */
  at?: string | null;
  /** consistency only: the attempt this entry banks. */
  attempt_id?: string | null;
}

export interface ChallengeLeaderboardRow {
  rank: number;
  user_id: string;
  name: string | null;
  /** time: best hold seconds; weight: best-lift total. */
  score: number;
  /** weight: {lift_type: max}; time: {"Plank": best_hold}. */
  best_by_lift: Record<string, number>;
  /** time only; null otherwise. */
  form_score: number | null;
  /** time only; best attempt's body_line_stdev_deg. null otherwise. */
  steadiness: number | null;
  /** id of the score-setting attempt; null when the athlete has no qualifying attempt. */
  attempt_id: string | null;
  clip_url: string | null;
  thumbnail_url: string | null;
  video_deleted?: boolean;
  /** ISO date of the best attempt. */
  date: string | null;
  weight_class: string | null;
  gender: string | null;
  attempt_count: number;
  /** Raw and clean rep counts of the best attempt on quality-scored boards. */
  reps_total?: number | null;
  clean_reps?: number | null;
  /** chronological qualifying attempts — powers the (step 3) sparkline. */
  history: ChallengeLeaderboardHistoryPoint[];
  /** consistency only: current run of met weeks. */
  streak?: number;
  best_streak?: number;
  weeks_met?: number;
  this_week?: ConsistencyThisWeek;
  /** consistency only: finished weeks and the week in progress, oldest first. */
  weeks?: ConsistencyWeek[];
  /** consistency only: lifts uploaded before week 1 (display only). */
  warmup_lifts?: number;
  /** True when the row's total includes an accepted recount. */
  recounted?: boolean;
}

export interface ChallengeLeaderboardMomentum {
  joined: number;
  uploaded_today: number;
}

export interface ChallengeLeaderboard {
  competition_id: string;
  metric: ChallengeMetric;
  lift_types: string[];
  momentum: ChallengeLeaderboardMomentum;
  /** Present when metric is "consistency". */
  consistency?: ConsistencyBlock;
  rows: ChallengeLeaderboardRow[];
}

export interface GolfLeaderboardEntry {
  rank: number;
  user_id: string;
  user_name: string;
  handicap_index: number;
  monthly_delta: number | null;
  rounds_played: number;
  rounds_used: number;
  best_differential: number | null;
  latest_snapshot_at: string | null;
}
