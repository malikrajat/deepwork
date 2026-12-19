import { describe, expect, it } from 'vitest';
import {
  VOICE_COMMAND_CHEATSHEET,
  applySpokenPunctuation,
  describeVoiceIntent,
  formatDictationText,
  parseVoiceIntent,
} from '../../src/app/core/utils/voice-command.util';

const NOW = new Date(2026, 11, 17, 10, 30, 0); // Thursday 2026-12-17

describe('spoken punctuation and formatting commands', () => {
  it('applies punctuation words and keeps punctuation attached', () => {
    const result = applySpokenPunctuation('hello comma how are you question mark');
    expect(result.text).toBe('hello, how are you?');
    expect(result.applied).toEqual(['comma', 'question mark']);
    expect(result.applications).toEqual([
      { command: 'comma', replacement: ',', kind: 'punctuation' },
      { command: 'question mark', replacement: '?', kind: 'punctuation' },
    ]);

    expect(applySpokenPunctuation('one period two exclamation mark').text).toBe('one. two!');
    expect(applySpokenPunctuation('note colon detail semicolon more').text).toBe(
      'note: detail; more',
    );
    expect(applySpokenPunctuation('wait ellipsis').text).toBe('wait…');
    expect(applySpokenPunctuation('a dash b').text).toBe('a-b');
    expect(applySpokenPunctuation('half slash full').text).toBe('half/full');
    expect(applySpokenPunctuation('fifty percent').text).toBe('fifty%');
    expect(applySpokenPunctuation('').text).toBe('');
  });

  it('handles brackets and paired quotes', () => {
    expect(applySpokenPunctuation('open parenthesis note close parenthesis').text).toBe('(note)');
    expect(applySpokenPunctuation('note open parenthesis aside close parenthesis').text).toBe(
      'note (aside)',
    );
    expect(applySpokenPunctuation('say open quote hello close quote now').text).toBe(
      'say "hello" now',
    );
    expect(applySpokenPunctuation('open quote start close quote').text).toBe('"start"');
  });

  it('applies formatting commands and edits the previous word', () => {
    expect(applySpokenPunctuation('first line new line second line new paragraph third').text).toBe(
      'first line\nsecond line\n\nthird',
    );
    expect(applySpokenPunctuation('before tab after').text).toContain('\t');
    expect(applySpokenPunctuation('hello comma world delete that').text).toBe('hello,');
    expect(applySpokenPunctuation('keep this scratch that').text).toBe('keep');
    expect(applySpokenPunctuation('delete that').text).toBe('');
    expect(applySpokenPunctuation('hello capitalize next world').text).toBe('hello World');
    expect(applySpokenPunctuation('this is old remove that new').text).toBe('this is new');
  });

  it('understands command words in other bundled languages', () => {
    expect(applySpokenPunctuation('hola coma cómo estás signo de interrogación').text).toBe(
      'hola, cómo estás?',
    );
    expect(applySpokenPunctuation('नमस्ते अल्पविराम कैसे हो प्रश्न चिह्न').text).toBe(
      'नमस्ते, कैसे हो?',
    );
    expect(applySpokenPunctuation('こんにちは 読点 元気 疑問符').text).toBe('こんにちは, 元気?');
    expect(applySpokenPunctuation('bonjour virgule ça va point final').text).toBe(
      'bonjour, ça va.',
    );
    expect(applySpokenPunctuation('hallo komma wie geht es punkt').text).toBe(
      'hallo, wie geht es.',
    );
    expect(applySpokenPunctuation('olá vírgula tudo bem ponto final').text).toBe('olá, tudo bem.');
    expect(applySpokenPunctuation('مرحبا فاصلة كيف حالك علامة استفهام').text).toBe(
      'مرحبا, كيف حالك?',
    );
  });

  it('respects disabled punctuation and formatting options', () => {
    expect(applySpokenPunctuation('hello comma world', { punctuation: false }).text).toBe(
      'hello comma world',
    );
    expect(applySpokenPunctuation('first new line second', { formatting: false }).text).toBe(
      'first new line second',
    );
    const disabled = applySpokenPunctuation('hello comma new line world question mark', {
      punctuation: false,
      formatting: false,
    });
    expect(disabled.text).toBe('hello comma new line world question mark');
    expect(disabled.applied).toEqual([]);
  });

  it('keeps literal punctuation, wake-word phrases and unknown words intact', () => {
    expect(applySpokenPunctuation('hello, world.  Already fine!').text).toBe(
      'hello, world. Already fine!',
    );
    expect(applySpokenPunctuation('  spaced   words  ').text).toBe('spaced words');
    expect(applySpokenPunctuation('hey deepwork stop listening').text).toBe(
      'hey deepwork stop listening',
    );
    expect(applySpokenPunctuation('period').text).toBe('.');
  });

  it('formats sentence casing without touching existing capitals', () => {
    expect(formatDictationText('hello world. how are you? fine! next line\nanother line')).toBe(
      'Hello world. How are you? Fine! Next line\nAnother line',
    );
    expect(formatDictationText('  spaced   words  ')).toBe('Spaced words');
    expect(formatDictationText('')).toBe('');
  });
});

describe('hands-free voice intents', () => {
  it('treats empty or plain phrases as dictation', () => {
    expect(parseVoiceIntent('', NOW)).toEqual({ kind: 'dictate', text: '' });
    expect(parseVoiceIntent('buy some milk', NOW)).toEqual({
      kind: 'dictate',
      text: 'buy some milk',
    });
    expect(parseVoiceIntent('stop the server', NOW).kind).toBe('dictate');
  });

  it('detects stop and wake-word stop commands', () => {
    for (const phrase of [
      'stop',
      'stop listening',
      'stop dictation!',
      'cancel dictation',
      'सुनना बंद करें',
      'dejar de escuchar',
      'arrêter d’écouter',
      'Zuhören beenden',
      'parar de ouvir',
      '停止聆听',
      'أوقف الاستماع',
      'hey deepwork stop listening',
    ]) {
      expect(parseVoiceIntent(phrase, NOW), phrase).toEqual({ kind: 'stop' });
    }
  });

  it('parses task triggers with priority, quadrant, deadline, tags and title cleanup', () => {
    expect(
      parseVoiceIntent('new task finish the report by tomorrow high priority #Work', NOW),
    ).toEqual({
      kind: 'create-task',
      draft: {
        title: 'Finish the report',
        priority: 1,
        quadrant: null,
        deadline: '2026-12-18',
        tags: ['work'],
      },
    });

    expect(parseVoiceIntent('add task call the client today urgent and important', NOW)).toEqual({
      kind: 'create-task',
      draft: {
        title: 'Call the client',
        priority: 3,
        quadrant: 'urgent-important',
        deadline: '2026-12-17',
        tags: [],
      },
    });

    expect(
      parseVoiceIntent('remind me to pay the invoice next week low priority', NOW),
    ).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Pay the invoice', priority: 4, deadline: '2026-12-24' },
    });
    expect(parseVoiceIntent('create task write the docs p2', NOW)).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Write the docs', priority: 2, deadline: null },
    });
    expect(parseVoiceIntent('new task prepare demo in 3 days medium priority', NOW)).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Prepare demo', priority: 3, deadline: '2026-12-20' },
    });
    expect(parseVoiceIntent('new task ship release on 2027-01-15', NOW)).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Ship release', deadline: '2027-01-15' },
    });
    expect(parseVoiceIntent('new task review plan by friday', NOW)).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Review plan', deadline: '2026-12-18' },
    });
    expect(parseVoiceIntent('todo book a meeting q2', NOW)).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Book a meeting', quadrant: 'important' },
    });
    expect(parseVoiceIntent('new task low value task q3', NOW)).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Low value task', quadrant: 'urgent' },
    });
    expect(parseVoiceIntent('new task tidy desk q4', NOW)).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Tidy desk', quadrant: 'neither' },
    });
  });

  it('handles multilingual task triggers and priority phrases', () => {
    expect(
      parseVoiceIntent('nueva tarea revisar el informe mañana alta prioridad', NOW),
    ).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Revisar el informe', deadline: '2026-12-18', priority: 1 },
    });
    expect(parseVoiceIntent('nouvelle tâche appeler le client demain', NOW)).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Appeler le client', deadline: '2026-12-18' },
    });
    expect(
      parseVoiceIntent('neue Aufgabe Bericht prüfen morgen hohe Priorität', NOW),
    ).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Bericht prüfen', deadline: '2026-12-18', priority: 1 },
    });
    expect(
      parseVoiceIntent('nova tarefa revisar relatório amanhã baixa prioridade', NOW),
    ).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Revisar relatório', deadline: '2026-12-18', priority: 4 },
    });
    expect(parseVoiceIntent('नया कार्य रिपोर्ट लिखें कल उच्च प्राथमिकता', NOW)).toMatchObject({
      kind: 'create-task',
      draft: { title: 'रिपोर्ट लिखें', deadline: '2026-12-18', priority: 1 },
    });
    expect(parseVoiceIntent('新しいタスク 明日 レポートを確認する', NOW)).toMatchObject({
      kind: 'create-task',
      draft: { title: 'レポートを確認する', deadline: '2026-12-18' },
    });
    expect(parseVoiceIntent('新任务 写报告 明天', NOW)).toMatchObject({
      kind: 'create-task',
      draft: { title: '写报告' },
    });
    expect(parseVoiceIntent('مهمة جديدة مراجعة التقرير غدًا أولوية عالية', NOW)).toMatchObject({
      kind: 'create-task',
      draft: { title: 'مراجعة التقرير', deadline: '2026-12-18', priority: 1 },
    });
  });

  it('parses task deadlines on a Friday for next-week phrasing', () => {
    const friday = new Date(2026, 11, 18, 9, 0, 0);
    expect(parseVoiceIntent('new task call Alex next friday', friday)).toMatchObject({
      kind: 'create-task',
      draft: { title: 'Call Alex', deadline: '2026-12-25' },
    });
    expect(parseVoiceIntent('new task call Alex this friday', friday)).toMatchObject({
      kind: 'create-task',
      draft: { deadline: '2026-12-18' },
    });
  });

  it('parses goal triggers with domain and date defaults', () => {
    const goal = parseVoiceIntent('new goal ship the DeepWork release by 2027-01-15', NOW);
    expect(goal).toEqual({
      kind: 'create-goal',
      draft: {
        name: 'Ship the DeepWork release',
        startDate: '2026-12-17',
        endDate: '2027-01-15',
        domain: 'professional',
      },
    });
    expect(parseVoiceIntent('create a personal goal run a marathon', NOW)).toMatchObject({
      kind: 'create-goal',
      draft: { name: 'Run a marathon', domain: 'personal', endDate: '2027-01-16' },
    });
    expect(parseVoiceIntent('nuevo objetivo aprender a cocinar', NOW)).toMatchObject({
      kind: 'create-goal',
      draft: { name: 'Aprender a cocinar', domain: 'professional' },
    });
    // A goal trigger with no name falls through to dictation.
    expect(parseVoiceIntent('new goal', NOW)).toEqual({ kind: 'dictate', text: 'new goal' });
    expect(parseVoiceIntent('new task', NOW)).toEqual({ kind: 'dictate', text: 'new task' });
  });

  it('falls back to the default deadline when a goal date is in the past', () => {
    expect(parseVoiceIntent('new personal goal retire early by 2020-01-01', NOW)).toMatchObject({
      kind: 'create-goal',
      draft: { endDate: '2027-01-16', domain: 'personal', name: 'Retire early' },
    });
  });

  it('parses focus, language and translation commands in several languages', () => {
    expect(parseVoiceIntent('start focus on writing the report', NOW)).toEqual({
      kind: 'start-focus',
      title: 'Writing the report',
    });
    expect(parseVoiceIntent('start pomodoro', NOW)).toEqual({ kind: 'start-focus', title: null });
    expect(parseVoiceIntent('empezar enfoque en estudiar', NOW)).toMatchObject({
      kind: 'start-focus',
      title: 'Estudiar',
    });

    expect(parseVoiceIntent('translate to Spanish', NOW)).toEqual({
      kind: 'translate',
      targetLanguage: 'es',
      text: '',
    });
    expect(parseVoiceIntent('translate this into हिंदी', NOW)).toMatchObject({
      kind: 'translate',
      targetLanguage: 'hi',
    });
    expect(parseVoiceIntent('traduire en français', NOW)).toMatchObject({
      kind: 'translate',
      targetLanguage: 'fr',
    });
    expect(parseVoiceIntent('traducir a alemán', NOW)).toMatchObject({
      kind: 'translate',
      targetLanguage: 'de',
    });
    expect(parseVoiceIntent('translate to Klingon', NOW).kind).toBe('dictate');

    expect(parseVoiceIntent('switch language to Hindi', NOW)).toEqual({
      kind: 'set-language',
      language: 'hi',
    });
    expect(parseVoiceIntent('speak in French', NOW)).toEqual({
      kind: 'set-language',
      language: 'fr',
    });
    expect(parseVoiceIntent('change the language to Japanese', NOW)).toEqual({
      kind: 'set-language',
      language: 'ja',
    });
    expect(parseVoiceIntent('use Spanish for dictation', NOW)).toEqual({
      kind: 'set-language',
      language: 'es',
    });
    expect(parseVoiceIntent('भाषा बदलें हिंदी', NOW)).toEqual({
      kind: 'set-language',
      language: 'hi',
    });
    expect(parseVoiceIntent('switch language to Elvish', NOW).kind).toBe('dictate');
  });

  it('describes every intent kind in plain language', () => {
    expect(describeVoiceIntent({ kind: 'dictate', text: 'hi' })).toBe('Dictate');
    expect(
      describeVoiceIntent({
        kind: 'create-task',
        draft: {
          title: 'Finish report',
          priority: 1,
          quadrant: 'urgent-important',
          deadline: '2026-12-18',
          tags: ['work'],
        },
      }),
    ).toBe('Create task: Finish report (due 2026-12-18 · P1 · urgent-important · #work)');
    expect(
      describeVoiceIntent({
        kind: 'create-task',
        draft: { title: 'Simple', priority: 3, quadrant: null, deadline: null, tags: [] },
      }),
    ).toBe('Create task: Simple');
    expect(
      describeVoiceIntent({
        kind: 'create-goal',
        draft: {
          name: 'Launch',
          startDate: '2026-12-17',
          endDate: '2027-01-15',
          domain: 'professional',
        },
      }),
    ).toBe('Create goal: Launch (professional, 2026-12-17 → 2027-01-15)');
    expect(describeVoiceIntent({ kind: 'start-focus', title: 'Write' })).toBe('Start focus: Write');
    expect(describeVoiceIntent({ kind: 'start-focus', title: null })).toBe('Start a focus session');
    expect(describeVoiceIntent({ kind: 'translate', targetLanguage: 'es', text: '' })).toBe(
      'Translate to Spanish',
    );
    expect(describeVoiceIntent({ kind: 'set-language', language: 'fr' })).toBe(
      'Switch dictation language to French',
    );
    expect(describeVoiceIntent({ kind: 'stop' })).toBe('Stop listening');
    expect(VOICE_COMMAND_CHEATSHEET.length).toBeGreaterThanOrEqual(5);
  });
});
