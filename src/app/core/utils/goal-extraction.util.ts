import {
  Goal,
  GoalBreakdownMethod,
  GoalDomain,
  GoalFrequency,
  GoalMilestone,
  normalizeGoalName,
} from '../models/goal.model';
import type { RecurrenceConfig } from '../models/task.model';
import type { SupportedLocale } from '../models/i18n.model';
import { getActiveLocale } from '../i18n/i18n-state';
import { localizeGoalExtractionResult, translateText } from './ai-localization.util';
import { journalText } from './journal-content.util';
import {
  alignmentGrade,
  alignmentReading,
  clamp,
  daysBetweenKeys,
  isValidDayKey,
  localDateKey,
  addDaysToKey,
  milestoneTargetDate,
  parseDayKey,
  priorityReason,
  priorityScore,
  sortWeekdays,
  taskLeverage,
  weekdayOfKey,
  isShallowTitle,
} from './goal.util';

/**
 * Deterministic, offline goal extraction for DeepWork.
 *
 * The engine reads the records the app already has — tasks, work sessions,
 * journal notes, habits and planned focus blocks — plus any pasted activity log,
 * and turns recurring evidence into structured, focus-aligned goals. There is
 * no model and no network call: the same records and `now` always produce the
 * same goals. Every goal carries its evidence, cadence, milestones and
 * validation-ready fields so the user can inspect and edit it.
 */

export interface ExtractionTask {
  id: string;
  title: string;
  description?: string;
  tags?: string[];
  status: string;
  priority: number;
  quadrant: string | null;
  deadline?: string | null;
  recurrence?: RecurrenceConfig | null;
  createdAt?: string;
  completedAt?: string | null;
}

export interface ExtractionSession {
  taskId: string | null;
  taskTitle?: string | null;
  type: string;
  durationActual: number;
  startedAt: string;
  interrupted?: boolean;
}

export interface ExtractionNote {
  date: string;
  content: string;
}

export interface ExtractionHabit {
  name: string;
}

export interface ExtractionBlock {
  id?: string;
  date: string;
  startMin: number;
  endMin: number;
  taskIds: string[];
}

export interface GoalExtractionInput {
  tasks: ExtractionTask[];
  sessions: ExtractionSession[];
  notes: ExtractionNote[];
  habits?: ExtractionHabit[];
  blocks?: ExtractionBlock[];
  now?: Date;
  /** Maximum number of goals to return. Defaults to 6. */
  maxGoals?: number;
  /** Target locale for generated goal text; defaults to the active session locale. */
  locale?: SupportedLocale;
}

export interface ExtractionSourceSummary {
  tasks: number;
  openTasks: number;
  sessions: number;
  focusMinutes: number;
  notes: number;
  habits: number;
  focusBlocks: number;
}

export interface ImmediatePriority {
  rank: number;
  goalId: string;
  name: string;
  domain: GoalDomain;
  score: number;
  reason: string;
}

export interface GoalExtractionResult {
  candidates: Goal[];
  sourceSummary: ExtractionSourceSummary;
  focusAlignment: number;
  alignmentGrade: string;
  alignmentReading: string;
  immediatePriorities: ImmediatePriority[];
  /** The rolling window used for sessions and focus blocks. */
  windowDays: number;
}

export interface ParsedLog {
  tasks: ExtractionTask[];
  sessions: ExtractionSession[];
  notes: ExtractionNote[];
}

interface ThemeDefinition {
  id: string;
  name: string;
  domain: GoalDomain;
  keywords: string[];
  /** Shallow-work containment theme: evidence is real, alignment is penalised. */
  shallow?: boolean;
  /** Catch-all for open commitments that match no named theme. */
  fallback?: boolean;
}

/**
 * The goal themes. Order is the tie-breaker when a task matches two themes
 * equally, so the more specific craft/health themes sit before the broader
 * execution fallback.
 */
export const GOAL_THEMES: readonly ThemeDefinition[] = [
  {
    id: 'ship',
    name: 'Ship the next product milestone',
    domain: 'professional',
    keywords: [
      'ship',
      'ships',
      'shipping',
      'launch',
      'launches',
      'launching',
      'release',
      'releases',
      'deploy',
      'deployment',
      'build',
      'builds',
      'building',
      'feature',
      'features',
      'bug',
      'bugs',
      'fix',
      'fixes',
      'fixing',
      'refactor',
      'code',
      'coding',
      'develop',
      'development',
      'developer',
      'implement',
      'implementation',
      'engineer',
      'engineering',
      'architecture',
      'api',
      'apis',
      'app',
      'apps',
      'software',
      'module',
      'modules',
      'engine',
      'engines',
      'prototype',
      'prototypes',
      'test',
      'tests',
      'testing',
      'qa',
      'integration',
      'integrations',
      'migrate',
      'migration',
      'migrations',
      'sync',
      'database',
      'databases',
      'backend',
      'frontend',
      'pull request',
      'pull requests',
      'debug',
      'debugging',
      'beta',
      'extraction',
    ],
  },
  {
    id: 'craft',
    name: 'Publish a substantial piece of work',
    domain: 'professional',
    keywords: [
      'write',
      'writes',
      'writing',
      'written',
      'draft',
      'drafts',
      'drafting',
      'essay',
      'essays',
      'article',
      'articles',
      'blog',
      'blogs',
      'book',
      'books',
      'manuscript',
      'thesis',
      'paper',
      'papers',
      'report',
      'reports',
      'reporting',
      'publish',
      'publishes',
      'publishing',
      'publication',
      'edit',
      'edits',
      'editing',
      'prose',
      'newsletter',
      'newsletters',
      'documentation',
      'docs',
      'content',
      'story',
      'stories',
      'storytelling',
      'screenplay',
      'copy',
      'outline',
      'outlines',
      'guide',
      'guides',
      'chapter',
      'chapters',
    ],
  },
  {
    id: 'learn',
    name: 'Complete a focused learning milestone',
    domain: 'professional',
    keywords: [
      'learn',
      'learning',
      'study',
      'studies',
      'studying',
      'course',
      'courses',
      'class',
      'classes',
      'tutorial',
      'tutorials',
      'research',
      'researching',
      'reading',
      'read',
      'reads',
      'notes',
      'note',
      'exam',
      'exams',
      'certification',
      'certify',
      'training',
      'skill',
      'skills',
      'language',
      'languages',
      'spanish',
      'french',
      'vocabulary',
      'textbook',
      'lecture',
      'lectures',
      'homework',
      'assignment',
      'assignments',
      'degree',
      'revise',
      'revision',
    ],
  },
  {
    id: 'client',
    name: 'Deliver high-trust client outcomes',
    domain: 'professional',
    keywords: [
      'client',
      'clients',
      'customer',
      'customers',
      'stakeholder',
      'stakeholders',
      'account',
      'accounts',
      'proposal',
      'proposals',
      'pitch',
      'pitches',
      'presentation',
      'presentations',
      'demo',
      'demos',
      'deliverable',
      'deliverables',
      'contract',
      'contracts',
      'onboarding',
      'sales',
      'deal',
      'deals',
      'negotiation',
      'negotiations',
    ],
  },
  {
    id: 'strategy',
    name: 'Clarify strategy and make the key decision',
    domain: 'professional',
    keywords: [
      'strategy',
      'strategies',
      'strategic',
      'roadmap',
      'roadmaps',
      'planning',
      'plan',
      'plans',
      'planned',
      'review',
      'reviews',
      'reviewing',
      'audit',
      'audits',
      'analysis',
      'analyze',
      'analyzing',
      'analyse',
      'decision',
      'decisions',
      'decide',
      'vision',
      'okr',
      'okrs',
      'metric',
      'metrics',
      'forecast',
      'forecasts',
      'prioritize',
      'prioritise',
      'quarterly',
      'business model',
      'pricing',
      'positioning',
      'retrospective',
      'postmortem',
      'goal',
      'goals',
      'objective',
      'objectives',
    ],
  },
  {
    id: 'career',
    name: 'Invest in professional growth',
    domain: 'professional',
    keywords: [
      'career',
      'careers',
      'interview',
      'interviews',
      'resume',
      'resumes',
      'cv',
      'portfolio',
      'promotion',
      'networking',
      'mentor',
      'mentorship',
      'job',
      'jobs',
      'application',
      'applications',
      'conference',
      'conferences',
      'talk',
      'talks',
      'speaking',
      'linkedin',
    ],
  },
  {
    id: 'contain',
    name: 'Contain shallow work and protect focus',
    domain: 'professional',
    shallow: true,
    keywords: [
      'email',
      'emails',
      'inbox',
      'slack',
      'chat',
      'chats',
      'message',
      'messages',
      'reply',
      'replies',
      'meeting',
      'meetings',
      'calendar',
      'schedule',
      'schedules',
      'scheduling',
      'invoice',
      'invoices',
      'expense',
      'expenses',
      'receipt',
      'receipts',
      'bookkeeping',
      'admin',
      'administrative',
      'paperwork',
      'status update',
      'status updates',
      'standup',
      'standups',
      'filing',
      'files',
      'follow up',
      'follow ups',
      'followup',
      'followups',
    ],
  },
  {
    id: 'health',
    name: 'Protect health and physical energy',
    domain: 'personal',
    keywords: [
      'health',
      'healthy',
      'workout',
      'workouts',
      'exercise',
      'exercises',
      'run',
      'runs',
      'running',
      'gym',
      'walk',
      'walks',
      'walking',
      'yoga',
      'stretching',
      'stretch',
      'sleep',
      'sleeping',
      'doctor',
      'doctors',
      'dentist',
      'checkup',
      'checkups',
      'check-up',
      'fitness',
      'meal',
      'meals',
      'cook',
      'cooking',
      'nutrition',
      'diet',
      'hydrate',
      'hydration',
      'therapy',
      'physio',
      'physiotherapy',
      'steps',
      'hike',
      'hiking',
      'marathon',
      'pushups',
      'cardio',
      'strength',
      'annual physical',
    ],
  },
  {
    id: 'mind',
    name: 'Make room for reflection and recovery',
    domain: 'personal',
    keywords: [
      'meditate',
      'meditation',
      'meditating',
      'mindfulness',
      'journal',
      'journaling',
      'gratitude',
      'reflect',
      'reflection',
      'reflecting',
      'breathe',
      'breathing',
      'quiet',
      'rest',
      'resting',
      'recovery',
      'recover',
      'decompress',
      'digital detox',
      'screen-free',
      'calm',
      'stillness',
      'retreat',
      'pause',
    ],
  },
  {
    id: 'relationships',
    name: 'Protect time for people who matter',
    domain: 'personal',
    keywords: [
      'family',
      'families',
      'friend',
      'friends',
      'friendship',
      'partner',
      'spouse',
      'wife',
      'husband',
      'kids',
      'children',
      'child',
      'parents',
      'parent',
      'mom',
      'mum',
      'dad',
      'mother',
      'father',
      'brother',
      'sister',
      'birthday',
      'birthdays',
      'anniversary',
      'dinner',
      'dinners',
      'visit',
      'visits',
      'visiting',
      'community',
      'relationship',
      'relationships',
      'date night',
      'gathering',
      'gatherings',
      'son',
      'daughter',
      'grandma',
      'grandpa',
    ],
  },
  {
    id: 'finance',
    name: 'Bring personal finances into order',
    domain: 'personal',
    keywords: [
      'savings',
      'save',
      'saves',
      'saving',
      'invest',
      'invests',
      'investing',
      'investment',
      'investments',
      'budget',
      'budgets',
      'budgeting',
      'bills',
      'bill',
      'debt',
      'debts',
      'loan',
      'loans',
      'mortgage',
      'tax',
      'taxes',
      'retirement',
      'emergency fund',
      'finance',
      'finances',
      'financial',
      'net worth',
      'subscription',
      'subscriptions',
      'index fund',
      'index funds',
      'stocks',
      'pension',
      'insurance',
      'rent',
      'money',
      'salary',
      'raise',
    ],
  },
  {
    id: 'home',
    name: 'Reset and maintain the home base',
    domain: 'personal',
    keywords: [
      'clean',
      'cleaning',
      'declutter',
      'decluttering',
      'tidy',
      'repair',
      'repairs',
      'home',
      'house',
      'apartment',
      'flat',
      'garden',
      'gardening',
      'garage',
      'move',
      'moves',
      'moving',
      'renovation',
      'renovations',
      'renovate',
      'laundry',
      'groceries',
      'grocery',
      'maintenance',
      'assemble',
      'furniture',
      'kitchen',
      'bathroom',
      'bedroom',
      'yard',
    ],
  },
  {
    id: 'creative',
    name: 'Nourish a personal creative practice',
    domain: 'personal',
    keywords: [
      'guitar',
      'piano',
      'music',
      'musical',
      'draw',
      'draws',
      'drawing',
      'sketch',
      'sketches',
      'sketching',
      'paint',
      'painting',
      'paintings',
      'photography',
      'photo',
      'photos',
      'hobby',
      'hobbies',
      'novel',
      'novels',
      'poem',
      'poems',
      'poetry',
      'pottery',
      'woodwork',
      'knit',
      'knitting',
      'bake',
      'baking',
      'creative',
      'creativity',
      'calligraphy',
      'dance',
      'dancing',
      'filmmaking',
      'instrument',
      'song',
      'songs',
      'compose',
      'composing',
    ],
  },
  {
    id: 'execution',
    name: 'Finish the most important open commitments',
    domain: 'professional',
    fallback: true,
    keywords: [],
  },
];

/** Normalised theme keywords, computed once. */
const NORMALISED_THEMES = GOAL_THEMES.map((theme, index) => ({
  theme,
  index,
  keywords: theme.keywords.map(normaliseForMatch),
}));

function normaliseForMatch(text: string): string {
  return ` ${(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
}

/**
 * The theme a piece of text belongs to, or null when nothing matches.
 * Whole-word/phrase matching keeps "email" from matching an unrelated word.
 */
export function classifyGoalTheme(text: string): string | null {
  const normalised = normaliseForMatch(text);
  let best: { id: string; hits: number } | null = null;
  for (const entry of NORMALISED_THEMES) {
    if (entry.theme.fallback) continue;
    let hits = 0;
    for (const keyword of entry.keywords) {
      if (keyword.length > 2 && normalised.includes(keyword)) hits++;
    }
    if (hits > 0 && (!best || hits > best.hits)) best = { id: entry.theme.id, hits };
  }
  return best?.id ?? null;
}

function themeIndex(id: string): number {
  return GOAL_THEMES.findIndex((theme) => theme.id === id);
}

// ── Pasted notes, activity logs and task logs ────────────────────────────────

interface ParsedTaskDetails {
  title: string;
  priority: 1 | 2 | 3 | 4;
  quadrant: ExtractionTask['quadrant'];
  tags: string[];
  deadline: string | null;
  done: boolean;
}

function parseTaskLine(raw: string): ParsedTaskDetails | null {
  let text = raw.trim();
  let done = false;
  let matched = false;

  if (/^[-*•]\s+/.test(text)) {
    text = text.replace(/^[-*•]\s+/, '');
    matched = true;
  }

  const box = /^\[( |x|X)\]\s*(.+)$/.exec(text);
  if (box) {
    done = box[1].toLowerCase() === 'x';
    text = box[2];
    matched = true;
  } else {
    const prefix = /^(todo|task|done|completed)\s*[:\-–]\s*(.+)$/i.exec(text);
    if (prefix) {
      done = /^(done|completed)$/i.test(prefix[1]);
      text = prefix[2];
      matched = true;
    }
  }
  if (!matched) return null;

  const tags: string[] = [];
  text = text.replace(/#([a-zA-Z0-9_-]+)/g, (_match, tag: string) => {
    tags.push(tag.toLowerCase());
    return ' ';
  });

  const flags = [...text.matchAll(/!(urgent-important|urgent|important|high|low|p[1-4])\b/gi)].map(
    (match) => match[1].toLowerCase(),
  );
  text = text.replace(/!(urgent-important|urgent|important|high|low|p[1-4])\b/gi, ' ');

  let priority: 1 | 2 | 3 | 4 = 3;
  let quadrant: ExtractionTask['quadrant'] = null;
  const pFlag = flags.find((flag) => /^p[1-4]$/.test(flag));
  if (pFlag) priority = Number(pFlag.slice(1)) as 1 | 2 | 3 | 4;

  if (
    flags.includes('urgent-important') ||
    (flags.includes('urgent') && flags.includes('important'))
  ) {
    priority = 1;
    quadrant = 'urgent-important';
  } else if (flags.includes('important') || flags.includes('high')) {
    if (!pFlag || priority > 2) priority = 2;
    quadrant = 'important';
  } else if (flags.includes('urgent')) {
    if (!pFlag) priority = 3;
    quadrant = 'urgent';
  } else if (flags.includes('low')) {
    if (!pFlag) priority = 4;
    quadrant = 'neither';
  } else if (pFlag) {
    quadrant = priority <= 2 ? 'important' : priority === 4 ? 'neither' : null;
  }

  let deadline: string | null = null;
  const due = /\bdue\s+(\d{4}-\d{2}-\d{2})\b/i.exec(text);
  if (due) {
    if (isValidDayKey(due[1])) {
      deadline = due[1];
      text = text.replace(due[0], ' ');
    } else {
      text = text.replace(due[0], ' ');
    }
  }

  const title = text
    .replace(/\s+/g, ' ')
    .replace(/[\s,;:\-–—]+$/, '')
    .trim();
  if (!title) return null;

  return {
    title: normalizeGoalName(title),
    priority,
    quadrant,
    tags,
    deadline,
    done,
  };
}

function isoAtLocalTime(dayKey: string, hour: number, minute: number): string {
  const date = parseDayKey(dayKey) ?? new Date();
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

/**
 * Reads pasted notes, task logs and activity logs.
 *
 * Recognised task lines: `[ ] …`, `[x] …`, `TODO: …`, `DONE: …`, `- …`, with
 * `#tags`, `!important` / `!urgent` / `!p1` flags and `due YYYY-MM-DD`.
 * Recognised activity lines: `45m deep work: …`, `2 pomodoros coding …`,
 * `Yesterday: 25m reading …`, with optional `interrupted` / `distracted`.
 * Everything else is treated as a dated note (default today).
 */
export function parsePastedLog(text: string, now: Date = new Date()): ParsedLog {
  const today = localDateKey(now);
  const nowIso = now.toISOString();
  const result: ParsedLog = { tasks: [], sessions: [], notes: [] };

  for (const rawLine of (text ?? '').split(/\r?\n/)) {
    const original = rawLine.trim();
    if (!original) continue;

    // Activity line: optional "Yesterday:" / "Today:" prefix, optional focus
    // label, then a duration followed by what the time was spent on.
    let activityText = original.replace(/^[-*•]\s+/, '');
    let explicitDay: string | null = null;
    const dayPrefix = /^(yesterday|today)\b\s*[:\-–]?\s*/i.exec(activityText);
    if (dayPrefix) {
      explicitDay = dayPrefix[1].toLowerCase() === 'yesterday' ? addDaysToKey(today, -1) : today;
      activityText = activityText.slice(dayPrefix[0].length).trim();
    }
    activityText = activityText
      .replace(/^(?:focus|activity|session|deep\s*work|worked\s+on)\s*[:\-–]\s*/i, '')
      .trim();
    const duration =
      /^(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|pomodoro|pomodoros)\b\s*(.*)$/i.exec(
        activityText,
      );
    if (duration) {
      const amount = Number(duration[1]);
      const unit = duration[2].toLowerCase();
      const multiplier = unit.startsWith('h') ? 60 : unit.startsWith('pomodoro') ? 25 : 1;
      const minutes = Math.round(amount * multiplier);
      if (minutes > 0) {
        const title =
          duration[3]
            .replace(/^[\s\-–—:|]+/, '')
            .replace(/^(?:deep\s*work|focus|session|activity|worked\s+on)\s*[:\-–]\s*/i, '')
            .replace(/^(?:on|for)\s+/i, '')
            .replace(/\s+/g, ' ')
            .trim() || 'Focused work';
        const interrupted = /\b(interrupted|distracted|aborted|fragmented)\b/i.test(title);
        const index = result.sessions.length;
        const day = explicitDay ?? addDaysToKey(today, -Math.floor(index / 2));
        const startedAt = isoAtLocalTime(day, 9, (index * 25) % 60);
        result.sessions.push({
          taskId: null,
          taskTitle: title,
          type: 'work',
          durationActual: minutes * 60,
          startedAt,
          interrupted,
        });
        continue;
      }
    }

    const task = parseTaskLine(original);
    if (task) {
      result.tasks.push({
        id: `pasted-task-${result.tasks.length + 1}`,
        title: task.title,
        description: '',
        tags: task.tags,
        status: task.done ? 'done' : 'todo',
        priority: task.priority,
        quadrant: task.quadrant,
        deadline: task.deadline,
        recurrence: null,
        createdAt: nowIso,
        completedAt: task.done ? nowIso : null,
      });
      continue;
    }

    let noteText = original;
    let noteDay = today;
    const datePrefix = /^(\d{4}-\d{2}-\d{2})\s*[:\-–]?\s*/.exec(noteText);
    if (datePrefix) {
      if (isValidDayKey(datePrefix[1])) noteDay = datePrefix[1];
      noteText = noteText.slice(datePrefix[0].length);
    }
    noteText = noteText.replace(/^(?:journal|note|reflection)\s*[:\-–]\s*/i, '').trim();
    if (noteText) result.notes.push({ date: noteDay, content: noteText });
  }

  return result;
}

/** A worked example for the extraction box, dated relative to `now`. */
export function buildSampleLog(now: Date = new Date()): string {
  const today = localDateKey(now);
  return [
    `[ ] Ship goal extraction beta #deepwork !important due ${addDaysToKey(today, 6)}`,
    `[ ] Review architecture notes for the sync engine #deepwork !important due ${addDaysToKey(today, 9)}`,
    '45m deep work: architecture notes for the goal extraction module',
    '2 pomodoros coding the overlap validation engine',
    `[ ] Write onboarding guide for the focus timer due ${addDaysToKey(today, 12)}`,
    '[x] Draft launch essay outline',
    '30m writing the launch essay section on shallow work',
    'Yesterday: 25m reading research notes on attention',
    '[ ] Book annual health checkup',
    '[ ] Plan Sunday dinner with family',
    '[ ] Walk 30 minutes after lunch',
    '[ ] Move 50k into index fund and cancel unused subscriptions',
    `Journal: I want to publish the launch essay before ${addDaysToKey(today, 14)} and keep a quiet reading hour after dinner. Evening workouts and a long walk with family this weekend matter too.`,
  ].join('\n');
}

// ── Evidence collection and scoring ──────────────────────────────────────────

interface BucketSession {
  minutes: number;
  interrupted: boolean;
  day: string;
}

interface BucketNote {
  text: string;
  date: string;
  explicit: boolean;
}

interface ThemeBucket {
  theme: ThemeDefinition;
  openTasks: ExtractionTask[];
  doneTasks: ExtractionTask[];
  sessions: BucketSession[];
  notes: BucketNote[];
  habits: ExtractionHabit[];
  blockDays: string[];
  blockCount: number;
}

function emptyBucket(theme: ThemeDefinition): ThemeBucket {
  return {
    theme,
    openTasks: [],
    doneTasks: [],
    sessions: [],
    notes: [],
    habits: [],
    blockDays: [],
    blockCount: 0,
  };
}

function taskTheme(task: ExtractionTask): string {
  return (
    classifyGoalTheme(
      `${task.title ?? ''} ${task.description ?? ''} ${(task.tags ?? []).join(' ')}`,
    ) ?? 'execution'
  );
}

function dayOfIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return localDateKey(date);
}

function splitSentences(content: string): string[] {
  return journalText(content)
    .split(/[.!?\n]+/)
    .map((sentence) => sentence.replace(/\s+/g, ' ').trim())
    .filter((sentence) => sentence.length >= 4);
}

function isExplicitGoal(sentence: string): boolean {
  return /\b(i want to|i plan to|i aim to|my goal is|aim to|plan to|intend to|committed to|need to|this week|this month|by \d{4}-\d{2}-\d{2}|before \d{4}-\d{2}-\d{2})\b/i.test(
    sentence,
  );
}

function evidenceScore(bucket: ThemeBucket): number {
  return (
    bucket.openTasks.length * 3 +
    bucket.doneTasks.length * 1 +
    Math.min(4, bucket.sessions.reduce((sum, session) => sum + session.minutes, 0) / 25) * 2 +
    bucket.notes.length * 1.5 +
    bucket.habits.length * 2 +
    bucket.blockCount * 1.2
  );
}

function collectEvidence(input: GoalExtractionInput, today: string): Map<string, ThemeBucket> {
  const buckets = new Map<string, ThemeBucket>(
    GOAL_THEMES.map((theme) => [theme.id, emptyBucket(theme)]),
  );
  const tasks = input.tasks ?? [];
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const recentCutoff = addDaysToKey(today, -30);
  const windowStart = addDaysToKey(today, -29);
  const windowEnd = addDaysToKey(today, 30);

  for (const task of tasks) {
    const themeId = taskTheme(task);
    const bucket = buckets.get(themeId) ?? (buckets.get('execution') as ThemeBucket);
    if (task.status !== 'done') {
      bucket.openTasks.push(task);
    } else {
      const completedDay = dayOfIso(task.completedAt ?? task.createdAt) ?? today;
      if (completedDay >= recentCutoff && themeId !== 'execution') bucket.doneTasks.push(task);
    }
  }

  for (const session of input.sessions ?? []) {
    if (session.type !== 'work' || !(session.durationActual > 0)) continue;
    const day = dayOfIso(session.startedAt);
    if (!day || day < windowStart || day > today) continue;
    const linkedTask = session.taskId ? taskById.get(session.taskId) : undefined;
    const title = linkedTask?.title ?? session.taskTitle ?? '';
    if (!title.trim()) continue;
    const themeId = classifyGoalTheme(title) ?? (linkedTask ? taskTheme(linkedTask) : 'execution');
    const bucket = buckets.get(themeId) ?? (buckets.get('execution') as ThemeBucket);
    bucket.sessions.push({
      minutes: session.durationActual / 60,
      interrupted: !!session.interrupted,
      day,
    });
  }

  for (const block of input.blocks ?? []) {
    if (!isValidDayKey(block.date) || block.date < today || block.date > windowEnd) continue;
    const seen = new Set<string>();
    for (const taskId of block.taskIds ?? []) {
      const task = taskById.get(taskId);
      const themeId = task ? taskTheme(task) : null;
      if (!themeId || seen.has(themeId)) continue;
      seen.add(themeId);
      const bucket = buckets.get(themeId);
      if (!bucket) continue;
      bucket.blockCount += 1;
      bucket.blockDays.push(block.date);
    }
  }

  for (const note of input.notes ?? []) {
    for (const sentence of splitSentences(note.content ?? '')) {
      const themeId = classifyGoalTheme(sentence);
      if (!themeId) continue;
      const bucket = buckets.get(themeId);
      if (!bucket) continue;
      bucket.notes.push({ text: sentence, date: note.date, explicit: isExplicitGoal(sentence) });
    }
  }

  for (const habit of input.habits ?? []) {
    const themeId = classifyGoalTheme(habit.name ?? '');
    if (themeId) buckets.get(themeId)?.habits.push(habit);
  }

  return buckets;
}

// ── Goal synthesis ───────────────────────────────────────────────────────────

function sortTasksByLeverage(tasks: ExtractionTask[], today: string): ExtractionTask[] {
  return tasks.toSorted((a, b) => {
    const leverage = taskLeverage(b) - taskLeverage(a);
    if (Math.abs(leverage) > 1e-9) return leverage;
    const da =
      a.deadline && isValidDayKey(a.deadline) && a.deadline >= today ? a.deadline : '9999-12-31';
    const db =
      b.deadline && isValidDayKey(b.deadline) && b.deadline >= today ? b.deadline : '9999-12-31';
    if (da !== db) return da.localeCompare(db);
    return a.title.localeCompare(b.title);
  });
}

function latestFutureDeadline(tasks: ExtractionTask[], today: string): string | null {
  const cap = addDaysToKey(today, 180);
  let latest: string | null = null;
  for (const task of tasks) {
    const deadline = task.deadline?.slice(0, 10) ?? '';
    if (!isValidDayKey(deadline) || deadline < today) continue;
    const bounded = deadline > cap ? cap : deadline;
    if (!latest || bounded > latest) latest = bounded;
  }
  return latest;
}

function deriveFrequency(bucket: ThemeBucket, today: string): GoalFrequency {
  let dailyInterval: number | null = null;
  let weeklyInterval: number | null = null;
  const weeklyDays = new Set<number>();
  let monthly = false;

  for (const task of bucket.openTasks) {
    const recurrence = task.recurrence;
    if (!recurrence) continue;
    const interval = Math.max(1, Math.round(recurrence.interval || 1));
    if (recurrence.frequency === 'daily') {
      dailyInterval = dailyInterval === null ? interval : Math.min(dailyInterval, interval);
    } else if (recurrence.frequency === 'weekly') {
      weeklyInterval = weeklyInterval === null ? interval : Math.min(weeklyInterval, interval);
      const days = recurrence.days?.length ? recurrence.days : [weekdayOfKey(today)];
      days.forEach((day) => weeklyDays.add(day));
    } else if (recurrence.frequency === 'monthly') {
      monthly = true;
    }
  }

  if (dailyInterval !== null) {
    return {
      cadence: 'daily',
      interval: dailyInterval,
      days: [],
      sessionsPerWeek: null,
      note: dailyInterval === 1 ? 'Daily touchpoint' : '',
    };
  }
  if (weeklyDays.size > 0) {
    const days = sortWeekdays([...weeklyDays]);
    return {
      cadence: 'weekly',
      interval: weeklyInterval ?? 1,
      days,
      sessionsPerWeek: days.length,
      note: '',
    };
  }
  if (monthly) {
    return {
      cadence: 'custom',
      interval: 1,
      days: [],
      sessionsPerWeek: null,
      note: 'Monthly checkpoint',
    };
  }

  const minutesByWeekday = new Map<number, number>();
  for (const session of bucket.sessions) {
    const weekday = weekdayOfKey(session.day);
    minutesByWeekday.set(weekday, (minutesByWeekday.get(weekday) ?? 0) + session.minutes);
  }
  const order = [1, 2, 3, 4, 5, 6, 0];
  const topDays = [...minutesByWeekday.entries()]
    .toSorted((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]))
    .slice(0, 3)
    .map(([weekday]) => weekday);

  if (topDays.length > 0) {
    const days = sortWeekdays(topDays);
    return {
      cadence: 'weekly',
      interval: 1,
      days,
      sessionsPerWeek: days.length,
      note: '',
    };
  }
  return {
    cadence: 'custom',
    interval: 1,
    days: [],
    sessionsPerWeek: 2,
    note: '2 deep-work blocks per week',
  };
}

function horizonFor(cadence: GoalFrequency['cadence']): number {
  if (cadence === 'daily') return 14;
  if (cadence === 'weekly') return 28;
  return 21;
}

function breakdownMethodFor(bucket: ThemeBucket, spanDays: number): GoalBreakdownMethod {
  if (bucket.theme.id === 'contain') return 'checklist';
  if (spanDays <= 14) return 'focus-blocks';
  if (spanDays <= 45) return 'weekly-sprints';
  return 'milestones';
}

function genericMilestoneTitles(method: GoalBreakdownMethod): string[] {
  switch (method) {
    case 'focus-blocks':
      return [
        'Define the finish line for this goal',
        'Protect the first deep-work block',
        'Review the result and close the loop',
      ];
    case 'weekly-sprints':
      return [
        'Set the weekly outcome and success signal',
        'Complete sprint one and review',
        'Complete sprint two and close the gap',
      ];
    case 'checklist':
      return [
        'List the shallow items that need batching',
        'Clear the batch in one protected slot',
        'Close the list and return to deep work',
      ];
    default:
      return [
        'Define the finish line and success signal',
        'Reach the midpoint checkpoint',
        'Review the outcome and close the loop',
      ];
  }
}

function milestoneTitlesFor(
  bucket: ThemeBucket,
  method: GoalBreakdownMethod,
  today: string,
): string[] {
  const titles: string[] = [];
  const seen = new Set<string>();
  const sourceTasks = bucket.openTasks.length > 0 ? bucket.openTasks : bucket.doneTasks;
  for (const task of sortTasksByLeverage(sourceTasks, today)) {
    const title = normalizeGoalName(task.title ?? '');
    const key = title.toLowerCase();
    if (!title || seen.has(key)) continue;
    seen.add(key);
    titles.push(title);
    if (titles.length === 4) break;
  }
  if (titles.length === 0) return genericMilestoneTitles(method);
  if (titles.length === 1) {
    titles.push(
      'Review progress and clear the next blocker',
      'Close the loop and capture what worked',
    );
  } else if (titles.length === 2) {
    titles.push('Review the outcome and close the loop');
  }
  return titles;
}

function breakdownNoteFor(
  method: GoalBreakdownMethod,
  milestoneCount: number,
  spanDays: number,
): string {
  if (method === 'focus-blocks') {
    return `${milestoneCount} milestones across ${spanDays + 1} day${spanDays === 0 ? '' : 's'} — each sized to fit a protected DeepWork block.`;
  }
  if (method === 'weekly-sprints') {
    return `${milestoneCount} weekly checkpoints so the goal keeps moving without daily deadline pressure.`;
  }
  if (method === 'checklist') {
    return 'Batch the shallow items into one checklist, then keep the rest of the day for deep work.';
  }
  return `${milestoneCount} milestones anchored to the End Date, with a checkpoint at each one.`;
}

/**
 * Focus alignment of a theme's evidence, 0–100:
 *   40% deep-work ratio (uninterrupted sessions; neutral 70 when none exist)
 *   30% task leverage (Eisenhower quadrant + priority)
 *   15% consistency (active/planned days, capped at three)
 *   15% inverse shallow load (shallow tasks, interruptions, shallow theme)
 */
function alignmentFor(bucket: ThemeBucket, today: string): number {
  const totalSessions = bucket.sessions.length;
  const interrupted = bucket.sessions.filter((session) => session.interrupted).length;
  const deepRatio = totalSessions > 0 ? 1 - interrupted / totalSessions : 0.7;

  const taskPool = bucket.openTasks.length > 0 ? bucket.openTasks : bucket.doneTasks;
  const leverage = taskPool.length
    ? clamp(taskPool.reduce((sum, task) => sum + taskLeverage(task), 0) / taskPool.length, 0, 1)
    : 0.5;

  const recentStart = addDaysToKey(today, -13);
  const upcomingEnd = addDaysToKey(today, 13);
  const activeDays = new Set<string>();
  for (const session of bucket.sessions) {
    if (session.day >= recentStart && session.day <= today) activeDays.add(session.day);
  }
  for (const day of bucket.blockDays) {
    if (day >= today && day <= upcomingEnd) activeDays.add(day);
  }
  const consistency = activeDays.size > 0 ? clamp(activeDays.size / 3, 0.35, 1) : 0.25;

  const shallowTasks = bucket.openTasks.filter((task) => isShallowTitle(task.title)).length;
  const shallowRatio = bucket.openTasks.length > 0 ? shallowTasks / bucket.openTasks.length : 0;
  const interruptedRatio = totalSessions > 0 ? interrupted / totalSessions : 0;
  const shallowLoad = clamp(
    shallowRatio * 0.75 + interruptedRatio * 0.35 + (bucket.theme.shallow ? 0.35 : 0),
    0,
    1,
  );

  return Math.round(
    100 *
      clamp(0.4 * deepRatio + 0.3 * leverage + 0.15 * consistency + 0.15 * (1 - shallowLoad), 0, 1),
  );
}

function localizationWord(text: string, locale: SupportedLocale): string {
  return locale === 'en-US' ? text : translateText(text, locale);
}

function pluralWord(
  count: number,
  singular: string,
  plural: string,
  locale: SupportedLocale,
): string {
  return `${count} ${localizationWord(count === 1 ? singular : plural, locale)}`;
}

function joinWithAnd(parts: string[], locale: SupportedLocale): string {
  if (parts.length === 0) return '';
  const conjunction = locale === 'de-DE' ? 'und' : locale === 'fr-FR' ? 'et' : 'and';
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} ${conjunction} ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')} ${conjunction} ${parts[parts.length - 1]}`;
}

function truncate(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

function whyFor(bucket: ThemeBucket, locale: SupportedLocale): string {
  const parts: string[] = [];
  if (bucket.openTasks.length) {
    parts.push(pluralWord(bucket.openTasks.length, 'open task', 'open tasks', locale));
  }
  if (bucket.doneTasks.length) {
    parts.push(
      pluralWord(
        bucket.doneTasks.length,
        'recently completed task',
        'recently completed tasks',
        locale,
      ),
    );
  }
  if (bucket.sessions.length) {
    const minutes = Math.round(bucket.sessions.reduce((sum, session) => sum + session.minutes, 0));
    const minuteUnit = locale === 'de-DE' ? 'Min.' : 'min';
    parts.push(
      `${pluralWord(bucket.sessions.length, 'focus session', 'focus sessions', locale)} (${minutes} ${minuteUnit})`,
    );
  }
  if (bucket.notes.length) {
    parts.push(pluralWord(bucket.notes.length, 'note', 'notes', locale));
  }
  if (bucket.habits.length) {
    parts.push(pluralWord(bucket.habits.length, 'habit', 'habits', locale));
  }
  if (bucket.blockCount) {
    parts.push(pluralWord(bucket.blockCount, 'planned block', 'planned blocks', locale));
  }

  let why = `${localizationWord('Anchored by', locale)} ${joinWithAnd(parts, locale)}.`;
  const explicit = bucket.notes.find((note) => note.explicit) ?? bucket.notes[0];
  if (explicit) {
    why += ` ${localizationWord('Your notes name it:', locale)} “${truncate(explicit.text, 110)}”`;
  } else if (bucket.theme.shallow) {
    why += ` ${localizationWord('Batching it protects deep-work hours from fragmentation.', locale)}`;
  } else if (bucket.theme.fallback) {
    why += ` ${localizationWord('These open commitments do not fit a named theme yet, so they are grouped by leverage.', locale)}`;
  } else if (bucket.theme.domain === 'personal') {
    why += ` ${localizationWord('Protecting time for it keeps personal priorities from being crowded out by work.', locale)}`;
  } else {
    why += ` ${localizationWord('Protecting time for it keeps your highest-leverage work moving before shallow tasks fill the day.', locale)}`;
  }
  return why;
}

interface CandidateSeed {
  bucket: ThemeBucket;
  score: number;
  goal: Goal;
}

function buildCandidate(
  bucket: ThemeBucket,
  today: string,
  nowIso: string,
  locale: SupportedLocale = getActiveLocale(),
): CandidateSeed {
  const frequency = deriveFrequency(bucket, today);
  const deadline = latestFutureDeadline(bucket.openTasks, today);
  const endDate = deadline ?? addDaysToKey(today, horizonFor(frequency.cadence));
  const spanDays = Math.max(0, daysBetweenKeys(today, endDate));
  const breakdownMethod = breakdownMethodFor(bucket, spanDays);
  const titles = milestoneTitlesFor(bucket, breakdownMethod, today);
  const milestones: GoalMilestone[] = titles.map((title, index) => ({
    id: `ms-${index + 1}`,
    title,
    targetDate: milestoneTargetDate(today, endDate, index, titles.length),
    done: false,
  }));
  const focusAlignment = alignmentFor(bucket, today);
  const linkedPool = bucket.openTasks.length > 0 ? bucket.openTasks : bucket.doneTasks;
  const linkedTaskIds = [...new Set(linkedPool.map((task) => task.id))].filter(
    (id) => !id.startsWith('pasted-'),
  );

  const goal: Goal = {
    id: `extracted-${bucket.theme.id}`,
    name: bucket.theme.name,
    why: whyFor(bucket, locale),
    domain: bucket.theme.domain,
    startDate: today,
    endDate,
    frequency,
    breakdownMethod,
    breakdownNote: breakdownNoteFor(breakdownMethod, milestones.length, spanDays),
    milestones,
    parentId: null,
    linkedTaskIds,
    focusAlignment,
    origin: 'extracted',
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: null,
  };
  return { bucket, score: evidenceScore(bucket), goal };
}

function selectSeeds(seeds: CandidateSeed[], maxGoals: number): CandidateSeed[] {
  const ranked = seeds.toSorted(
    (a, b) => b.score - a.score || themeIndex(a.bucket.theme.id) - themeIndex(b.bucket.theme.id),
  );
  const selected = ranked.slice(0, maxGoals);
  if (selected.length === 0 || maxGoals < 2) return selected;

  const domains = new Set(selected.map((seed) => seed.goal.domain));
  if (domains.size === 2) return selected;
  const missing: GoalDomain = domains.has('personal') ? 'professional' : 'personal';
  const replacement = ranked.find(
    (seed) => seed.goal.domain === missing && !selected.includes(seed),
  );
  if (!replacement) return selected;

  // Replace the lowest-evidence goal that belongs to the over-represented
  // domain, so a first extraction still offers both professional and personal
  // objectives whenever the user's records support both.
  for (let index = selected.length - 1; index >= 0; index--) {
    if (selected[index].goal.domain !== missing) {
      selected[index] = replacement;
      break;
    }
  }
  return selected;
}

/**
 * Extract focus-aligned goals from the supplied records.
 *
 * The function is pure: identical inputs and `now` produce identical goals.
 * Candidates are returned as normal `Goal` records with `origin: 'extracted'`,
 * so tracking one is a save rather than a second conversion.
 */
export function extractGoals(input: GoalExtractionInput): GoalExtractionResult {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const today = localDateKey(now);
  const maxGoals = clamp(Math.round(input.maxGoals ?? 6), 1, 12);
  const windowDays = 30;
  const locale = input.locale ?? getActiveLocale();

  const buckets = collectEvidence(input, today);
  const seeds: CandidateSeed[] = [];
  for (const bucket of buckets.values()) {
    if (bucket.theme.fallback && bucket.openTasks.length === 0) continue;
    if (evidenceScore(bucket) < 1.5) continue;
    seeds.push(buildCandidate(bucket, today, nowIso, locale));
  }

  const selected = selectSeeds(seeds, maxGoals);

  const scored = selected.map((seed) => {
    const linkedOpenTasks = seed.bucket.openTasks;
    const score = priorityScore(seed.goal, { linkedOpenTasks, today });
    const reason = priorityReason(seed.goal, { linkedOpenTasks, today, locale });
    return { seed, score, reason };
  });
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.seed.goal.endDate.localeCompare(b.seed.goal.endDate) ||
      a.seed.goal.name.localeCompare(b.seed.goal.name) ||
      themeIndex(a.seed.bucket.theme.id) - themeIndex(b.seed.bucket.theme.id),
  );

  const candidates = scored.map((entry) => entry.seed.goal);
  const immediatePriorities: ImmediatePriority[] = scored.slice(0, 3).map((entry, index) => ({
    rank: index + 1,
    goalId: entry.seed.goal.id,
    name: entry.seed.goal.name,
    domain: entry.seed.goal.domain,
    score: entry.score,
    reason: entry.reason,
  }));

  const totalWeight = scored.reduce((sum, entry) => sum + entry.seed.score, 0);
  const focusAlignment =
    totalWeight > 0
      ? Math.round(
          scored.reduce(
            (sum, entry) => sum + entry.seed.goal.focusAlignment * entry.seed.score,
            0,
          ) / totalWeight,
        )
      : 0;

  const windowStart = addDaysToKey(today, -29);
  const windowEnd = addDaysToKey(today, 30);
  const windowWorkSessions = (input.sessions ?? []).filter((session) => {
    if (session.type !== 'work' || !(session.durationActual > 0)) return false;
    const day = dayOfIso(session.startedAt);
    return !!day && day >= windowStart && day <= today;
  });
  const focusMinutes = Math.round(
    windowWorkSessions.reduce((sum, session) => sum + session.durationActual / 60, 0),
  );
  const knownTaskIds = new Set((input.tasks ?? []).map((task) => task.id));
  const focusBlocks = (input.blocks ?? []).filter(
    (block) =>
      isValidDayKey(block.date) &&
      block.date >= today &&
      block.date <= windowEnd &&
      (block.taskIds ?? []).some((id) => knownTaskIds.has(id)),
  ).length;

  const result: GoalExtractionResult = {
    candidates,
    sourceSummary: {
      tasks: (input.tasks ?? []).length,
      openTasks: (input.tasks ?? []).filter((task) => task.status !== 'done').length,
      sessions: windowWorkSessions.length,
      focusMinutes,
      notes: (input.notes ?? []).length,
      habits: (input.habits ?? []).length,
      focusBlocks,
    },
    focusAlignment,
    alignmentGrade: candidates.length > 0 ? alignmentGrade(focusAlignment, locale) : 'No signal',
    alignmentReading:
      candidates.length > 0
        ? alignmentReading(focusAlignment, locale)
        : 'Not enough signals yet. Add tasks, finish focus sessions, write journal notes or paste an activity log to measure focus alignment.',
    immediatePriorities,
    windowDays,
  };
  return locale === 'en-US' ? result : localizeGoalExtractionResult(result, locale);
}
