import {
  VOICE_LANGUAGES,
  voiceLanguage,
  type VoiceCommandApplication,
  type VoiceGoalDraft,
  type VoiceIntent,
  type VoiceLanguageCode,
  type VoiceTaskDraft,
  type VoiceTaskPriority,
} from '../models/voice.model';
import type { TaskQuadrant } from '../models/task.model';
import type { SupportedLocale } from '../models/i18n.model';
import { getActiveLocale } from '../i18n/i18n-state';
import { translate } from '../i18n/catalogs';
import '../i18n/packs/shared';
import { VOICE_LANGUAGE_ALIASES, normalizeDictionaryKey } from './voice-translation.util';

/**
 * Spoken punctuation, formatting commands and hands-free intents.
 *
 * Commands are matched as whole phrases in any of the bundled languages, so
 * "hello comma how are you question mark" becomes "hello, how are you?" and
 * "new task finish the report by tomorrow high priority" turns into a task
 * draft with a real local deadline. Everything here is deterministic and pure.
 */

type CommandGroup = 'punctuation' | 'formatting';

interface SpokenAction {
  kind: 'punct' | 'format' | 'edit' | 'caps';
  replacement: string;
  label: string;
  group: CommandGroup;
  /** Where the replacement sits relative to surrounding words. */
  spacing?: 'attach-left' | 'attach-right' | 'attach-both' | 'newline' | 'none';
  quote?: boolean;
}

const ACTIONS: SpokenAction[] = [
  {
    kind: 'punct',
    replacement: '.',
    label: 'period',
    group: 'punctuation',
    spacing: 'attach-left',
  },
  {
    kind: 'punct',
    replacement: ',',
    label: 'comma',
    group: 'punctuation',
    spacing: 'attach-left',
  },
  {
    kind: 'punct',
    replacement: '?',
    label: 'question mark',
    group: 'punctuation',
    spacing: 'attach-left',
  },
  {
    kind: 'punct',
    replacement: '!',
    label: 'exclamation mark',
    group: 'punctuation',
    spacing: 'attach-left',
  },
  { kind: 'punct', replacement: ':', label: 'colon', group: 'punctuation', spacing: 'attach-left' },
  {
    kind: 'punct',
    replacement: ';',
    label: 'semicolon',
    group: 'punctuation',
    spacing: 'attach-left',
  },
  { kind: 'punct', replacement: '-', label: 'dash', group: 'punctuation', spacing: 'attach-both' },
  {
    kind: 'punct',
    replacement: '…',
    label: 'ellipsis',
    group: 'punctuation',
    spacing: 'attach-left',
  },
  {
    kind: 'punct',
    replacement: '(',
    label: 'open parenthesis',
    group: 'punctuation',
    spacing: 'attach-right',
  },
  {
    kind: 'punct',
    replacement: ')',
    label: 'close parenthesis',
    group: 'punctuation',
    spacing: 'attach-left',
  },
  {
    kind: 'punct',
    replacement: '"',
    label: 'open quote',
    group: 'punctuation',
    spacing: 'attach-right',
    quote: true,
  },
  {
    kind: 'punct',
    replacement: '"',
    label: 'close quote',
    group: 'punctuation',
    spacing: 'attach-left',
    quote: true,
  },
  { kind: 'punct', replacement: '/', label: 'slash', group: 'punctuation', spacing: 'attach-both' },
  {
    kind: 'punct',
    replacement: '%',
    label: 'percent',
    group: 'punctuation',
    spacing: 'attach-left',
  },
  {
    kind: 'format',
    replacement: '\n',
    label: 'new line',
    group: 'formatting',
    spacing: 'newline',
  },
  {
    kind: 'format',
    replacement: '\n\n',
    label: 'new paragraph',
    group: 'formatting',
    spacing: 'newline',
  },
  { kind: 'format', replacement: '\t', label: 'tab', group: 'formatting', spacing: 'newline' },
  { kind: 'format', replacement: '', label: 'delete that', group: 'formatting', spacing: 'none' },
  {
    kind: 'caps',
    replacement: '',
    label: 'capitalize next',
    group: 'formatting',
    spacing: 'none',
  },
];

const ACTION_PHRASES: Array<[number, string[]]> = [
  [
    0,
    [
      'full stop',
      'period',
      'dot',
      'पूर्ण विराम',
      'फुल स्टॉप',
      'punto final',
      'punto',
      'point final',
      'point',
      'punkt',
      'ponto final',
      'ponto',
      '句点',
      'まる',
      '句号',
      'نقطة',
    ],
  ],
  [
    1,
    [
      'comma',
      'अल्पविराम',
      'कॉमा',
      'coma',
      'virgule',
      'komma',
      'vírgula',
      '読点',
      'コンマ',
      '逗号',
      'فاصلة',
    ],
  ],
  [
    2,
    [
      'question mark',
      'signo de interrogación',
      'point d’interrogation',
      "point d'interrogation",
      'fragezeichen',
      'ponto de interrogação',
      'प्रश्न चिह्न',
      '疑問符',
      'はてな',
      '问号',
      'علامة استفهام',
    ],
  ],
  [
    3,
    [
      'exclamation mark',
      'exclamation point',
      'signo de exclamación',
      'signo de exclamacion',
      "point d'exclamation",
      'ausrufezeichen',
      'ponto de exclamação',
      'विस्मयादिबोधक चिह्न',
      '感嘆符',
      '感叹号',
      'علامة تعجب',
    ],
  ],
  [
    4,
    [
      'colon',
      'कोलन',
      'dos puntos',
      'deux-points',
      'doppelpunkt',
      'dois-pontos',
      'コロン',
      '冒号',
      'نقطتان',
    ],
  ],
  [
    5,
    [
      'semicolon',
      'semi colon',
      'अर्धविराम',
      'punto y coma',
      'point-virgule',
      'semikolon',
      'ponto e vírgula',
      'セミコロン',
      '分号',
      'فاصلة منقوطة',
    ],
  ],
  [
    6,
    [
      'dash',
      'hyphen',
      'डैश',
      'guion',
      'tiret',
      'bindestrich',
      'hífen',
      'ハイフン',
      '破折号',
      'شرطة',
    ],
  ],
  [
    7,
    [
      'ellipsis',
      'dot dot dot',
      'इलिप्सिस',
      'puntos suspensivos',
      'points de suspension',
      'auslassungspunkte',
      'reticências',
      '三点リーダー',
      '省略号',
      'نقاط الحذف',
    ],
  ],
  [
    8,
    [
      'open parenthesis',
      'open parentheses',
      'open bracket',
      'कोष्ठक खोलें',
      'abrir paréntesis',
      'ouvrir la parenthèse',
      'klammer auf',
      'abrir parêntese',
      '開き括弧',
      '左括号',
      'قوس افتتاحي',
    ],
  ],
  [
    9,
    [
      'close parenthesis',
      'close parentheses',
      'close bracket',
      'कोष्ठक बंद करें',
      'cerrar paréntesis',
      'fermer la parenthèse',
      'klammer zu',
      'fechar parêntese',
      '閉じ括弧',
      '右括号',
      'قوس إغلاق',
    ],
  ],
  [
    10,
    [
      'open quote',
      'open quotes',
      'उद्धरण खोलें',
      'abrir comillas',
      'ouvrir les guillemets',
      'anführungszeichen auf',
      'abrir aspas',
      '開き引用符',
      '左引号',
      'فتح علامة تنصيص',
    ],
  ],
  [
    11,
    [
      'close quote',
      'close quotes',
      'end quote',
      'unquote',
      'उद्धरण बंद करें',
      'cerrar comillas',
      'fermer les guillemets',
      'anführungszeichen zu',
      'fechar aspas',
      '閉じ引用符',
      '右引号',
      'إغلاق علامة تنصيص',
    ],
  ],
  [
    12,
    [
      'slash',
      'forward slash',
      'स्लैश',
      'barra',
      'barre oblique',
      'schrägstrich',
      'barra invertida',
      'スラッシュ',
      '斜杠',
      'شرطة مائلة',
    ],
  ],
  [
    13,
    [
      'percent',
      'percent sign',
      'प्रतिशत',
      'por ciento',
      'pour cent',
      'prozent',
      'por cento',
      'パーセント',
      '百分号',
      'بالمئة',
    ],
  ],
  [
    14,
    [
      'new line',
      'newline',
      'line break',
      'next line',
      'नई पंक्ति',
      'nueva línea',
      'nouvelle ligne',
      'neue zeile',
      'nova linha',
      '改行',
      '换行',
      'سطر جديد',
    ],
  ],
  [
    15,
    [
      'new paragraph',
      'paragraph break',
      'नया पैराग्राफ',
      'nuevo párrafo',
      'nouveau paragraphe',
      'neuer absatz',
      'novo parágrafo',
      '新しい段落',
      '新段落',
      'فقرة جديدة',
    ],
  ],
  [
    16,
    [
      'tab key',
      'tab',
      'टैब',
      'tabulador',
      'tabulation',
      'tabulator',
      'tabulação',
      'タブ',
      '制表符',
      'علامة جدولة',
    ],
  ],
  [
    17,
    [
      'delete that',
      'scratch that',
      'remove that',
      'undo that',
      'उसे हटाएँ',
      'पूर्ववत करें',
      'borrar eso',
      'deshacer',
      'supprimer ça',
      'annuler',
      'das löschen',
      'rückgängig',
      'apagar isso',
      'desfazer',
      '取り消し',
      '削除して',
      '删除那个',
      '撤销',
      'احذف ذلك',
      'تراجع',
    ],
  ],
  [
    18,
    [
      'capitalize next',
      'capitalize',
      'अगला बड़ा अक्षर',
      'mayúscula siguiente',
      'majuscule suivante',
      'nächstes groß',
      'maiúscula seguinte',
      '次を大文字',
      '下一个大写',
      'تكبير التالي',
    ],
  ],
];

interface CompiledSpokenAction {
  action: SpokenAction;
  words: string[];
}

const COMMAND_INDEX = new Map<string, CompiledSpokenAction>();
let COMMAND_MAX_WORDS = 1;

function compileCommandIndex(): void {
  for (const [actionIndex, phrases] of ACTION_PHRASES) {
    const action = ACTIONS[actionIndex];
    for (const phrase of phrases) {
      const key = normalizeDictionaryKey(phrase);
      if (!key || COMMAND_INDEX.has(key)) continue;
      const words = key.split(' ').filter(Boolean);
      COMMAND_INDEX.set(key, { action, words });
      if (words.length > COMMAND_MAX_WORDS) COMMAND_MAX_WORDS = words.length;
    }
  }
}
compileCommandIndex();

export interface SpokenCommandOptions {
  /** Enable spoken punctuation words (comma, period, question mark…). */
  punctuation?: boolean;
  /** Enable formatting and edit commands (new line, delete that, capitalize next…). */
  formatting?: boolean;
}

export interface SpokenPunctuationResult {
  text: string;
  applied: string[];
  applications: VoiceCommandApplication[];
}

interface WordToken {
  kind: 'word' | 'space' | 'other';
  text: string;
  lower: string;
}

function tokenizeWords(text: string): WordToken[] {
  const tokens: WordToken[] = [];
  const pattern = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*|\s+|[^\p{L}\p{M}\s]+/gu;
  for (const match of text.matchAll(pattern)) {
    const value = match[0];
    if (/^\s+$/.test(value)) tokens.push({ kind: 'space', text: value, lower: value });
    else if (/^[\p{L}\p{M}]/u.test(value)) {
      tokens.push({ kind: 'word', text: value, lower: normalizeDictionaryKey(value) });
    } else tokens.push({ kind: 'other', text: value, lower: value });
  }
  return tokens;
}

function deleteLastWord(result: string): string {
  const trimmed = result.replace(/[ \t]+$/g, '');
  if (!trimmed) return '';
  const match = /[\p{L}\p{M}\p{N}'’.-]+[.,!?;:]?$/u.exec(trimmed);
  if (!match) return trimmed;
  return trimmed.slice(0, trimmed.length - match[0].length).replace(/[ \t]+$/g, '');
}

/**
 * Apply voice-activated punctuation, formatting and edit commands.
 * Unknown words pass through untouched.
 */
export function applySpokenPunctuation(
  text: string,
  options: SpokenCommandOptions = {},
): SpokenPunctuationResult {
  const punctuation = options.punctuation ?? true;
  const formatting = options.formatting ?? true;
  const tokens = tokenizeWords(text ?? '');
  const applied: string[] = [];
  const applications: VoiceCommandApplication[] = [];
  let result = '';
  let pendingSpace = false;
  let suppressSpace = false;
  let capitalizeNext = false;
  let quoteOpen = false;

  const pushWord = (word: string): void => {
    let value = word;
    if (capitalizeNext) {
      value = value[0] ? value[0].toUpperCase() + value.slice(1) : value;
      capitalizeNext = false;
    }
    if (
      pendingSpace &&
      !suppressSpace &&
      result &&
      !result.endsWith('\n') &&
      !result.endsWith('\t') &&
      !/[[({‘“]$/.test(result)
    ) {
      result += ' ';
    }
    result += value;
    pendingSpace = false;
    suppressSpace = false;
  };

  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (token.kind === 'space') {
      if (result && !suppressSpace) pendingSpace = true;
      i++;
      continue;
    }
    if (token.kind === 'other') {
      const value = token.text;
      if (/^[.,;:!?%…)\]}]+$/.test(value)) result = result.replace(/[ \t]+$/g, '');
      result += value;
      pendingSpace = false;
      suppressSpace = false;
      i++;
      continue;
    }

    // Collect up to COMMAND_MAX_WORDS words separated only by spaces.
    const wordIndices: number[] = [];
    for (let j = i; j < tokens.length && wordIndices.length < COMMAND_MAX_WORDS; j++) {
      if (tokens[j].kind === 'word') {
        wordIndices.push(j);
        continue;
      }
      if (tokens[j].kind === 'space') continue;
      break;
    }

    let matched = false;
    for (let take = wordIndices.length; take >= 1; take--) {
      const chosen = wordIndices.slice(0, take);
      const key = chosen.map((idx) => tokens[idx].lower).join(' ');
      const compiled = COMMAND_INDEX.get(key);
      if (!compiled) continue;
      const action = compiled.action;
      if (action.group === 'punctuation' && !punctuation) continue;
      if (action.group === 'formatting' && !formatting) continue;

      applied.push(action.label);
      applications.push({
        command: key,
        replacement: action.replacement,
        kind:
          action.kind === 'punct' ? 'punctuation' : action.kind === 'edit' ? 'edit' : 'formatting',
      });

      if (action.kind === 'caps') {
        capitalizeNext = true;
        if (result && !/\s$/.test(result)) pendingSpace = true;
        suppressSpace = false;
      } else if (action.label === 'delete that') {
        result = deleteLastWord(result);
        pendingSpace = false;
        suppressSpace = false;
      } else if (action.spacing === 'newline') {
        result = result.replace(/[ \t]+$/g, '') + action.replacement;
        pendingSpace = false;
        suppressSpace = false;
      } else if (action.quote) {
        if (!quoteOpen) {
          if (pendingSpace && result && !/\s$/.test(result)) result += ' ';
          result += action.replacement;
          pendingSpace = false;
          suppressSpace = true;
          quoteOpen = true;
        } else {
          result = result.replace(/[ \t]+$/g, '') + action.replacement;
          pendingSpace = true;
          suppressSpace = false;
          quoteOpen = false;
        }
      } else if (action.spacing === 'attach-left') {
        result = result.replace(/[ \t]+$/g, '') + action.replacement;
        pendingSpace = true;
        suppressSpace = false;
      } else if (action.spacing === 'attach-both') {
        result = result.replace(/[ \t]+$/g, '') + action.replacement;
        pendingSpace = false;
        suppressSpace = true;
      } else if (action.spacing === 'attach-right') {
        if (result && !/[\s([{"'“‘]$/.test(result)) result += ' ';
        result += action.replacement;
        pendingSpace = false;
        suppressSpace = true;
      }
      i = chosen[chosen.length - 1] + 1;
      matched = true;
      break;
    }
    if (matched) continue;

    pushWord(token.text);
    i++;
  }

  const cleaned = result
    .replace(/[ \t]+([,.;:!?%…)\]}])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim();

  return { text: cleaned, applied, applications };
}

/** Sentence-case dictation and tidy whitespace without touching existing capitals. */
export function formatDictationText(text: string): string {
  const cleaned = (text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
  if (!cleaned) return '';
  return cleaned.replace(
    /(^|[.!?]\s+|\n+)(\p{Ll})/gu,
    (_match, prefix: string, letter: string) => `${prefix}${letter.toUpperCase()}`,
  );
}

// ── Hands-free intents ──────────────────────────────────────────────────────

const TASK_TRIGGERS = [
  'remind me to',
  'create a task',
  'create task',
  'add a task',
  'add task',
  'new task',
  'make a task',
  'to do',
  'todo',
  'नया कार्य',
  'कार्य जोड़ें',
  'कार्य बनाएँ',
  'मुझे याद दिलाएँ',
  'nueva tarea',
  'agregar tarea',
  'crear tarea',
  'recuérdame',
  'nouvelle tâche',
  'ajouter une tâche',
  'créer une tâche',
  'rappelle-moi de',
  'neue aufgabe',
  'aufgabe hinzufügen',
  'aufgabe erstellen',
  'erinnere mich daran',
  'nova tarefa',
  'adicionar tarefa',
  'criar tarefa',
  'lembre-me de',
  '新しいタスク',
  'タスクを追加',
  'タスクを作成',
  '思い出させて',
  '新任务',
  '添加任务',
  '创建任务',
  '提醒我',
  'مهمة جديدة',
  'إضافة مهمة',
  'إنشاء مهمة',
  'ذكرني أن',
];

const GOAL_TRIGGERS = [
  'create a personal goal',
  'new personal goal',
  'create a goal',
  'create goal',
  'add a goal',
  'add goal',
  'new goal',
  'set a goal',
  'नया व्यक्तिगत लक्ष्य',
  'नया लक्ष्य',
  'लक्ष्य बनाएँ',
  'nuevo objetivo personal',
  'nuevo objetivo',
  'crear objetivo',
  'nouvel objectif personnel',
  'nouvel objectif',
  'créer un objectif',
  'neues persönliches ziel',
  'neues ziel',
  'ziel erstellen',
  'novo objetivo pessoal',
  'novo objetivo',
  'criar objetivo',
  '新しい目標',
  '目標を作成',
  '新目标',
  '创建目标',
  'هدف شخصي جديد',
  'هدف جديد',
  'إنشاء هدف',
];

const STOP_PHRASES = new Set([
  'stop',
  'stop listening',
  'stop dictation',
  'stop voice typing',
  'cancel dictation',
  'end dictation',
  'सुनना बंद करें',
  'dejar de escuchar',
  "arrêter d'écouter",
  'zuhören beenden',
  'parar de ouvir',
  '聞き取りを停止',
  '停止聆听',
  'أوقف الاستماع',
]);

const FOCUS_TRIGGERS = [
  'start focus on',
  'start focus',
  'start a focus session on',
  'start a focus session',
  'start pomodoro on',
  'start pomodoro',
  'empezar enfoque en',
  'empezar enfoque',
  'iniciar foco en',
  'iniciar foco',
  'फोकस शुरू करें',
  'commencer la concentration',
  'fokus starten',
  'フォーカスを開始',
  '开始专注',
  'ابدأ التركيز',
];

const TRANSLATE_PATTERNS = [
  /^(?:translate(?:\s+(?:this|it))?\s+(?:to|into))\s+(.+)$/i,
  /^(?:traducir(?:\s+esto)?\s+a)\s+(.+)$/i,
  /^(?:traduire(?:\s+ceci)?\s+en)\s+(.+)$/i,
  /^(?:übersetzen(?:\s+dies)?\s+nach)\s+(.+)$/i,
  /^(?:traduzir(?:\s+isto)?\s+para)\s+(.+)$/i,
  /^(?:में अनुवाद करें)\s+(.+)$/,
  /^(.+?)\s*(?:में अनुवाद करें)$/,
  /^(?:翻訳先|に翻訳)\s*(.+)$/,
  /^(?:翻译成)\s*(.+)$/,
  /^(?:ترجم(?:\s+هذا)?\s+إلى)\s+(.+)$/,
];

const SET_LANGUAGE_PATTERNS = [
  /^(?:switch|change|set)\s+(?:the\s+)?language\s+(?:to|into)\s+(.+)$/i,
  /^(?:speak|dictate|write)\s+in\s+(.+)$/i,
  /^(?:use)\s+(.+?)\s+(?:language|for dictation)$/i,
  /^(?:भाषा बदलें)\s*(.*)$/,
  /^(?:cambiar idioma a)\s+(.+)$/i,
  /^(?:changer la langue en)\s+(.+)$/i,
  /^(?:sprache wechseln zu)\s+(.+)$/i,
  /^(?:mudar idioma para)\s+(.+)$/i,
  /^(?:言語を切り替える)\s*(.*)$/,
  /^(?:切换语言为)\s*(.+)$/,
  /^(?:غيّر اللغة إلى)\s+(.+)$/,
];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

function isValidIsoDay(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return (
    date.getFullYear() === Number(match[1]) &&
    date.getMonth() === Number(match[2]) - 1 &&
    date.getDate() === Number(match[3])
  );
}

const WEEKDAYS: ReadonlyArray<[string, number]> = [
  ['sunday', 0],
  ['monday', 1],
  ['tuesday', 2],
  ['wednesday', 3],
  ['thursday', 4],
  ['friday', 5],
  ['saturday', 6],
  ['domingo', 0],
  ['lunes', 1],
  ['martes', 2],
  ['miércoles', 3],
  ['jueves', 4],
  ['viernes', 5],
  ['sábado', 6],
  ['dimanche', 0],
  ['lundi', 1],
  ['mardi', 2],
  ['mercredi', 3],
  ['jeudi', 4],
  ['vendredi', 5],
  ['samedi', 6],
  ['sonntag', 0],
  ['montag', 1],
  ['dienstag', 2],
  ['mittwoch', 3],
  ['donnerstag', 4],
  ['freitag', 5],
  ['samstag', 6],
  ['sunday', 0],
  ['domingo', 0],
  ['segunda-feira', 1],
  ['terça-feira', 2],
  ['quarta-feira', 3],
  ['quinta-feira', 4],
  ['sexta-feira', 5],
  ['sábado', 6],
];

const DATE_WORDS: ReadonlyArray<[RegExp, number]> = [
  [
    /(?<![\p{L}\p{N}])(?:today|tonight|hoy|aujourd'hui|heute|hoje|आज|今日|今天|اليوم)(?![\p{L}\p{N}])/iu,
    0,
  ],
  [
    /(?<![\p{L}\p{N}])(?:tomorrow|mañana|demain|morgen|amanhã|कल|明日|明天|غدًا)(?![\p{L}\p{N}])/iu,
    1,
  ],
  [
    /(?<![\p{L}\p{N}])(?:next week|la próxima semana|la semaine prochaine|nächste woche|na próxima semana|अगले सप्ताह|来週|下周|الأسبوع القادم)(?![\p{L}\p{N}])/iu,
    7,
  ],
];

function weekdayIndex(word: string): number | null {
  const key = normalizeDictionaryKey(word);
  for (const [name, index] of WEEKDAYS) {
    if (key === name) return index;
  }
  return null;
}

interface DateExtraction {
  deadline: string | null;
  rest: string;
}

function extractDeadline(input: string, now: Date): DateExtraction {
  let text = input;
  let deadline: string | null = null;

  const isoWithPrefix = /\b(?:by|on|due|for|before|until)?\s*(\d{4}-\d{2}-\d{2})\b/i.exec(text);
  if (isoWithPrefix && isValidIsoDay(isoWithPrefix[1])) {
    deadline = isoWithPrefix[1];
    text = text.replace(isoWithPrefix[0], ' ');
    return { deadline, rest: text };
  }

  const relative = /\b(?:by|on|due|for|before|until)?\s*in\s+(\d{1,3})\s+(days?|weeks?)\b/i.exec(
    text,
  );
  if (relative) {
    const amount = Number(relative[1]);
    const days = relative[2].toLowerCase().startsWith('week') ? amount * 7 : amount;
    if (Number.isFinite(amount) && amount >= 0 && amount <= 3650) {
      deadline = localDayKey(addDays(now, days));
      text = text.replace(relative[0], ' ');
      return { deadline, rest: text };
    }
  }

  for (const [pattern, offset] of DATE_WORDS) {
    const match = pattern.exec(text);
    if (!match) continue;
    deadline = localDayKey(addDays(now, offset));
    // Strip the date phrase and a preposition directly in front of it.
    const start = match.index;
    const before = text.slice(0, start);
    const prefix = /\b(?:by|on|due|for|before|until)\s+$/i.exec(before);
    const cutStart = prefix ? start - prefix[0].length : start;
    text = `${text.slice(0, cutStart)} ${text.slice(start + match[0].length)}`;
    break;
  }

  if (!deadline) {
    const weekdayPattern =
      /(?<![\p{L}\p{N}])(?:(by|on|due|for|before|until|next|this)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|domingo|lunes|martes|miércoles|jueves|viernes|sábado|dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi|sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag|segunda-feira|terça-feira|quarta-feira|quinta-feira|sexta-feira)(?![\p{L}\p{N}])/iu.exec(
        text,
      );
    if (weekdayPattern) {
      const target = weekdayIndex(weekdayPattern[2]);
      if (target !== null) {
        const today = now.getDay();
        let diff = (target - today + 7) % 7;
        if (diff === 0 && (weekdayPattern[1] ?? '').toLowerCase() === 'next') diff = 7;
        deadline = localDayKey(addDays(now, diff));
        text = text.replace(weekdayPattern[0], ' ');
      }
    }
  }

  return { deadline, rest: text };
}

function cleanTitle(value: string): string {
  let title = value
    .replace(/\s+/g, ' ')
    .replace(/^[\s,:;\-–—]+/, '')
    .replace(/[\s,:;\-–—]+$/, '')
    .replace(/\b(?:by|on|due|for|before|until)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!title) return '';
  title = title[0].toUpperCase() + title.slice(1);
  return title.slice(0, 120).trimEnd();
}

function stripTagMetadata(input: string): { text: string; tags: string[] } {
  const tags: string[] = [];
  const text = input.replace(/#([\p{L}\p{N}_-]+)/gu, (_match, tag: string) => {
    const value = tag.toLowerCase().slice(0, 32);
    if (!tags.includes(value)) tags.push(value);
    return ' ';
  });
  return { text, tags };
}

const PRIORITY_PATTERNS: ReadonlyArray<[RegExp, VoiceTaskPriority | 'p']> = [
  [/\b(?:priority\s*)?p\s*([1-4])\b/i, 'p'],
  [/\b(?:high|urgent|critical)\s+priority\b/i, 1],
  [/\bpriority\s+(?:high|urgent|critical)\b/i, 1],
  [/\b(?:medium|normal)\s+priority\b/i, 3],
  [/\bpriority\s+(?:medium|normal)\b/i, 3],
  [/\b(?:low|later)\s+priority\b/i, 4],
  [/\bpriority\s+(?:low|later)\b/i, 4],
  [/उच्च प्राथमिकता/, 1],
  [/मध्यम प्राथमिकता/, 3],
  [/कम प्राथमिकता/, 4],
  [/\b(?:alta prioridad)\b/i, 1],
  [/\b(?:prioridad media)\b/i, 3],
  [/\b(?:baja prioridad)\b/i, 4],
  [/(?<![\p{L}])haute priorité(?![\p{L}])/iu, 1],
  [/(?<![\p{L}])priorité moyenne(?![\p{L}])/iu, 3],
  [/(?<![\p{L}])faible priorité(?![\p{L}])/iu, 4],
  [/\b(?:hohe priorität)\b/i, 1],
  [/\b(?:mittlere priorität)\b/i, 3],
  [/\b(?:niedrige priorität)\b/i, 4],
  [/\b(?:alta prioridade)\b/i, 1],
  [/\b(?:prioridade média)\b/i, 3],
  [/\b(?:baixa prioridade)\b/i, 4],
  [/أولوية عالية/, 1],
  [/أولوية متوسطة/, 3],
  [/أولوية منخفضة/, 4],
  [/\b(?:高優先度|高优先级)\b/, 1],
  [/\b(?:中優先度|中优先级)\b/, 3],
  [/\b(?:低優先度|低优先级)\b/, 4],
];

function extractPriority(input: string): { priority: VoiceTaskPriority | null; rest: string } {
  let text = input;
  for (const [pattern, value] of PRIORITY_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const priority = (value === 'p' ? Number(match[1]) : value) as VoiceTaskPriority;
    text = text.replace(match[0], ' ');
    return { priority, rest: text };
  }
  return { priority: null, rest: text };
}

const QUADRANT_PATTERNS: ReadonlyArray<[RegExp, TaskQuadrant]> = [
  [
    /\b(?:urgent\s+and\s+important|urgent\s+important|do first|q1)\b|अत्यावश्यक और महत्वपूर्ण|urgente e importante|urgent et important|dringend und wichtig|عاجل ومهم/i,
    'urgent-important',
  ],
  [
    /\b(?:important\s+(?:and\s+)?not\s+urgent|important\s+but\s+not\s+urgent|schedule quadrant|q2)\b|महत्वपूर्ण परंतु अत्यावश्यक नहीं|importante pero no urgente|important mais pas urgent|wichtig aber nicht dringend|importante mas não urgente|重要但不紧急|مهم وغير عاجل/i,
    'important',
  ],
  [
    /\b(?:urgent\s+(?:and\s+)?not\s+important|urgent\s+but\s+not\s+important|delegate quadrant|delegate|q3)\b|अत्यावश्यक परंतु महत्वपूर्ण नहीं|urgente pero no importante|urgent mais pas important|dringend aber nicht wichtig|urgente mas não importante|紧急但不重要|عاجل وغير مهم/i,
    'urgent',
  ],
  [
    /\b(?:neither|not\s+urgent\s+(?:and\s+)?not\s+important|eliminate quadrant|eliminate|q4)\b|समाप्त करें|eliminar|éliminer|eliminieren|排除する|استبعد/i,
    'neither',
  ],
];

function extractQuadrant(input: string): { quadrant: TaskQuadrant | null; rest: string } {
  let text = input;
  for (const [pattern, quadrant] of QUADRANT_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    text = text.replace(match[0], ' ');
    return { quadrant, rest: text };
  }
  return { quadrant: null, rest: text };
}

function extractLanguageFromText(input: string): {
  language: VoiceLanguageCode | null;
  rest: string;
} {
  const normalized = input.trim().toLowerCase();
  if (!normalized) return { language: null, rest: input };
  const candidates: Array<{ query: string; language: VoiceLanguageCode }> = [];
  for (const language of VOICE_LANGUAGES) {
    candidates.push({ query: language.code, language: language.code });
    candidates.push({ query: language.name.toLowerCase(), language: language.code });
    candidates.push({ query: language.nativeName.toLowerCase(), language: language.code });
  }
  for (const [query, language] of Object.entries(VOICE_LANGUAGE_ALIASES)) {
    candidates.push({ query: normalizeDictionaryKey(query), language });
  }
  // Longest query first, so "english" is tried before "en" and native names
  // beat two-letter codes.
  candidates.sort((a, b) => b.query.length - a.query.length);
  for (const candidate of candidates) {
    if (!normalized.startsWith(candidate.query)) continue;
    const boundary = normalized.slice(candidate.query.length);
    if (boundary && !/^[\s,.:;!?]/.test(boundary)) continue;
    return { language: candidate.language, rest: boundary.replace(/^[\s,.:;!?]+/, '').trim() };
  }
  return { language: null, rest: input };
}

function matchPrefix(
  input: string,
  triggers: ReadonlyArray<string>,
): { trigger: string; rest: string } | null {
  const lower = input.trim().toLowerCase();
  const sorted = [...triggers].sort((a, b) => b.length - a.length);
  for (const trigger of sorted) {
    if (!lower.startsWith(trigger)) continue;
    const boundary = lower.slice(trigger.length);
    if (boundary && !/^[\s,:;\-–—]/.test(boundary)) continue;
    return {
      trigger,
      rest: input
        .trim()
        .slice(trigger.length)
        .replace(/^[\s,:;\-–—]+/, '')
        .trim(),
    };
  }
  return null;
}

function buildTaskDraft(rest: string, now: Date): VoiceTaskDraft | null {
  let text = rest;
  const withTags = stripTagMetadata(text);
  text = withTags.text;
  const priority = extractPriority(text);
  text = priority.rest;
  const quadrant = extractQuadrant(text);
  text = quadrant.rest;
  const date = extractDeadline(text, now);
  text = date.rest;
  const title = cleanTitle(text);
  if (!title) return null;
  return {
    title,
    priority: priority.priority ?? 3,
    quadrant: quadrant.quadrant,
    deadline: date.deadline,
    tags: withTags.tags,
  };
}

function buildGoalDraft(rest: string, trigger: string, now: Date): VoiceGoalDraft | null {
  let text = rest;
  const withTags = stripTagMetadata(text);
  text = withTags.text;
  const priority = extractPriority(text);
  text = priority.rest;
  const date = extractDeadline(text, now);
  text = date.rest;
  const name = cleanTitle(text);
  if (!name) return null;
  const startDate = localDayKey(now);
  const endDate = date.deadline ?? localDayKey(addDays(now, 30));
  const safeEnd = endDate < startDate ? localDayKey(addDays(now, 30)) : endDate;
  const domain = /personal|व्यक्तिगत|personnel|persönlich|pessoal|个人|شخصي/i.test(trigger)
    ? 'personal'
    : 'professional';
  return { name, startDate, endDate: safeEnd, domain };
}

/**
 * Parse a finished transcript into a dictation, task, goal, focus, language or
 * translation intent. The clock is injectable so date phrases stay testable.
 */
export function parseVoiceIntent(rawText: string, now: Date = new Date()): VoiceIntent {
  const trimmed = (rawText ?? '').trim();
  const normalized = normalizeDictionaryKey(trimmed.replace(/[.!?]+$/g, ''));
  if (!trimmed) return { kind: 'dictate', text: '' };

  const lower = trimmed.toLowerCase();
  const withoutWake = lower.startsWith('hey deepwork ')
    ? trimmed.slice('hey deepwork '.length).trim()
    : trimmed;
  const normalizedWithoutWake = normalizeDictionaryKey(withoutWake.replace(/[.!?]+$/g, ''));

  if (STOP_PHRASES.has(normalized) || STOP_PHRASES.has(normalizedWithoutWake)) {
    return { kind: 'stop' };
  }

  for (const pattern of TRANSLATE_PATTERNS) {
    const match = pattern.exec(withoutWake);
    if (!match) continue;
    const extracted = extractLanguageFromText(match[1]);
    if (extracted.language) {
      return { kind: 'translate', targetLanguage: extracted.language, text: '' };
    }
  }

  for (const pattern of SET_LANGUAGE_PATTERNS) {
    const match = pattern.exec(withoutWake);
    if (!match) continue;
    const extracted = extractLanguageFromText(match[1] ?? '');
    if (extracted.language) return { kind: 'set-language', language: extracted.language };
  }

  const goalMatch = matchPrefix(withoutWake, GOAL_TRIGGERS);
  if (goalMatch) {
    const draft = buildGoalDraft(goalMatch.rest, goalMatch.trigger, now);
    if (draft) return { kind: 'create-goal', draft };
  }

  const taskMatch = matchPrefix(withoutWake, TASK_TRIGGERS);
  if (taskMatch) {
    const draft = buildTaskDraft(taskMatch.rest, now);
    if (draft) return { kind: 'create-task', draft };
  }

  const focusMatch = matchPrefix(withoutWake, FOCUS_TRIGGERS);
  if (focusMatch) {
    const title = cleanTitle(focusMatch.rest);
    return { kind: 'start-focus', title: title || null };
  }

  return { kind: 'dictate', text: trimmed };
}

/** Human-readable one-liner for overlays, toasts and history rows. */
function languageLabel(code: VoiceLanguageCode, locale: SupportedLocale): string {
  const fallback = voiceLanguage(code).name;
  return translate(locale, `components.voice.languages.${code}`, {}, { fallback });
}

export function describeVoiceIntent(
  intent: VoiceIntent,
  locale: SupportedLocale = getActiveLocale(),
): string {
  const tr = (key: string, fallback: string, params: Record<string, string> = {}) =>
    translate(locale, `components.voice.intents.${key}`, params, { fallback });
  switch (intent.kind) {
    case 'create-task': {
      const bits: string[] = [];
      if (intent.draft.deadline) bits.push(`due ${intent.draft.deadline}`);
      if (intent.draft.priority !== 3) bits.push(`P${intent.draft.priority}`);
      if (intent.draft.quadrant) bits.push(intent.draft.quadrant);
      if (intent.draft.tags.length) bits.push(intent.draft.tags.map((tag) => `#${tag}`).join(' '));
      const title = intent.draft.title;
      return `${tr('createTask', `Create task: ${title}`, { title })}${bits.length ? ` (${bits.join(' · ')})` : ''}`;
    }
    case 'create-goal': {
      const { name, domain, startDate, endDate } = intent.draft;
      return tr('createGoal', `Create goal: ${name} (${domain}, ${startDate} → ${endDate})`, {
        name,
        domain,
        start: startDate,
        end: endDate,
      });
    }
    case 'start-focus':
      return intent.title
        ? tr('startFocus', `Start focus: ${intent.title}`, { title: intent.title })
        : tr('startSession', 'Start a focus session');
    case 'translate':
      return tr('translateTo', `Translate to ${languageLabel(intent.targetLanguage, locale)}`, {
        language: languageLabel(intent.targetLanguage, locale),
      });
    case 'set-language':
      return tr(
        'switchLanguage',
        `Switch dictation language to ${languageLabel(intent.language, locale)}`,
        { language: languageLabel(intent.language, locale) },
      );
    case 'stop':
      return tr('stop', 'Stop listening');
    default:
      return tr('dictate', 'Dictate');
  }
}

export const VOICE_COMMAND_CHEATSHEET: ReadonlyArray<{
  id: string;
  category: string;
  examples: string;
  detail: string;
}> = [
  {
    id: 'punctuation',
    category: 'Punctuation',
    examples: '“comma”, “period”, “question mark”, “exclamation mark”, “colon”, “open quote”',
    detail:
      'Supported command words in all nine bundled languages; punctuation attaches to the preceding word.',
  },
  {
    id: 'formatting',
    category: 'Formatting',
    examples: '“new line”, “new paragraph”, “capitalize next”, “delete that”',
    detail:
      'Hands-free editing without lifting the keyboard; “delete that / scratch that / undo” removes the last word.',
  },
  {
    id: 'tasks',
    category: 'Tasks',
    examples: '“new task finish the report by tomorrow high priority #work”',
    detail:
      'Parses priority P1–P4, Eisenhower quadrant, tags, today/tomorrow/weekdays/ISO dates and “in N days”.',
  },
  {
    id: 'goals',
    category: 'Goals',
    examples: '“new goal ship the DeepWork release by 2027-01-15”',
    detail:
      'Creates a structured goal with start and end dates; say “new personal goal” for the personal domain.',
  },
  {
    id: 'language',
    category: 'Language',
    examples: '“translate to Spanish”, “switch language to Hindi”, “speak in French”',
    detail: 'Changes the active dictation language or translation target locally.',
  },
  {
    id: 'control',
    category: 'Focus & control',
    examples: '“start focus on writing the report”, “stop listening”',
    detail:
      'Starts a focus intent or closes the microphone; the global shortcut Ctrl/Cmd+Shift+V starts dictation from any page.',
  },
];
