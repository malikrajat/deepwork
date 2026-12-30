import type { AiPhraseEntry, GlossaryTerm, SupportedLocale } from '../models/i18n.model';

/**
 * Standardised DeepWork domain glossary (en-US / de-DE / fr-FR).
 *
 * Internal relational IDs, ISO-8601 timestamps and schema keys stay
 * language-agnostic; these labels are the canonical display translations used
 * by the local AI output pipeline and validation logs.
 */
export const AI_GLOSSARY: readonly GlossaryTerm[] = [
  {
    id: 'deepwork',
    keepLiteral: true,
    labels: { 'en-US': 'DeepWork', 'de-DE': 'DeepWork', 'fr-FR': 'DeepWork' },
    note: 'Product name — never translated.',
  },
  {
    id: 'focusBlock',
    labels: {
      'en-US': 'DeepWork focus block',
      'de-DE': 'DeepWork-Fokusblock',
      'fr-FR': 'bloc de concentration DeepWork',
    },
  },
  {
    id: 'pomodoroSession',
    labels: {
      'en-US': 'Pomodoro session',
      'de-DE': 'Pomodoro-Sitzung',
      'fr-FR': 'session Pomodoro',
    },
  },
  {
    id: 'parentId',
    labels: { 'en-US': 'Parent ID', 'de-DE': 'Parent-ID', 'fr-FR': 'ID parent' },
  },
  {
    id: 'sessionId',
    labels: { 'en-US': 'Session ID', 'de-DE': 'Session-ID', 'fr-FR': 'ID de session' },
  },
  {
    id: 'milestone',
    labels: { 'en-US': 'Milestone', 'de-DE': 'Meilenstein', 'fr-FR': 'Jalon' },
  },
  {
    id: 'goal',
    labels: { 'en-US': 'Goal', 'de-DE': 'Ziel', 'fr-FR': 'Objectif' },
  },
  {
    id: 'progress',
    labels: { 'en-US': 'Progress', 'de-DE': 'Fortschritt', 'fr-FR': 'Progression' },
  },
  {
    id: 'status',
    labels: { 'en-US': 'Status', 'de-DE': 'Status', 'fr-FR': 'Statut' },
  },
  {
    id: 'deepWorkHours',
    labels: {
      'en-US': 'Deep-work hours',
      'de-DE': 'Deep-Work-Stunden',
      'fr-FR': 'Heures de concentration profonde',
    },
  },
  {
    id: 'focusAlignment',
    labels: {
      'en-US': 'Focus alignment',
      'de-DE': 'Fokus-Ausrichtung',
      'fr-FR': 'Alignement de concentration',
    },
  },
  {
    id: 'todoKey',
    keepLiteral: true,
    labels: { 'en-US': 'TODO', 'de-DE': 'TODO', 'fr-FR': 'TODO' },
    note: 'Schema key — never translated.',
  },
  {
    id: 'inProgressKey',
    keepLiteral: true,
    labels: { 'en-US': 'IN_PROGRESS', 'de-DE': 'IN_PROGRESS', 'fr-FR': 'IN_PROGRESS' },
    note: 'Schema key — never translated.',
  },
  {
    id: 'completedKey',
    keepLiteral: true,
    labels: { 'en-US': 'COMPLETED', 'de-DE': 'COMPLETED', 'fr-FR': 'COMPLETED' },
    note: 'Schema key — never translated.',
  },
];

/** Look up one glossary label with en-US fallback. */
export function glossaryLabel(id: string, locale: SupportedLocale): string | undefined {
  const entry = AI_GLOSSARY.find((item) => item.id === id);
  if (!entry) return undefined;
  return entry.labels[locale] ?? entry.labels['en-US'];
}

function p(id: string, en: string, de: string, fr: string): AiPhraseEntry {
  return { id, en, de, fr };
}

/**
 * Offline phrase bank for deterministic localisation of every AI-generated
 * workflow output: goals, milestones, daily task breakdowns, Pomodoro labels,
 * progress roll-ups, adaptive rescheduling notices and productivity tips.
 * Longest-phrase-first matching is applied by the localiser.
 */
export const AI_PHRASES: readonly AiPhraseEntry[] = [
  // ── Status, quadrants & Pomodoro labels ──────────────────────────────────
  p('status.todoChip', '[TODO]', '[OFFEN]', '[À_FAIRE]'),
  p('status.inProgressChip', '[IN_PROGRESS]', '[IN_ARBEIT]', '[EN_COURS]'),
  p('status.completedChip', '[COMPLETED]', '[ERLEDIGT]', '[TERMINÉ]'),
  p('status.todoLabel', 'To do', 'Offen', 'À faire'),
  p('status.inProgressLabel', 'In progress', 'In Arbeit', 'En cours'),
  p('status.completedLabel', 'Completed', 'Abgeschlossen', 'Terminé'),
  p('status.done', 'Done', 'Erledigt', 'Terminé'),
  p('status.planned', 'Planned', 'Geplant', 'Planifié'),
  p('status.scheduled', 'Scheduled', 'Terminiert', 'Planifié'),
  p('status.onTrack', 'On Track', 'Auf Kurs', 'Dans les temps'),
  p('status.atRisk', 'At Risk', 'Gefährdet', 'À risque'),
  p('status.blocked', 'Blocked', 'Blockiert', 'Bloqué'),
  p('status.overdue', 'Overdue', 'Überfällig', 'En retard'),
  p('status.ahead', 'Ahead', 'Voraus', 'En avance'),
  p('status.behind', 'Behind', 'Zurück', 'En retard'),
  p(
    'status.overlapWarning',
    'Overlap Warning',
    'Überlappungswarnung',
    'Avertissement de chevauchement',
  ),
  p(
    'status.overlapAtRisk',
    'Overlap / At Risk',
    'Überlappung / Gefährdet',
    'Chevauchement / À risque',
  ),
  p('status.conflictBlocked', 'Conflict / Blocked', 'Konflikt / Blockiert', 'Conflit / Bloqué'),
  p(
    'status.todoDesc',
    'Not started — waiting for selection.',
    'Noch nicht begonnen — wartet auf Auswahl.',
    'Pas encore commencé — en attente de sélection.',
  ),
  p(
    'status.inProgressDesc',
    'Active focus session.',
    'Aktive Fokus-Sitzung.',
    'Session de concentration active.',
  ),
  p(
    'status.completedDesc',
    'Finished; actual duration logged.',
    'Abgeschlossen; tatsächliche Dauer erfasst.',
    'Terminé ; durée réelle enregistrée.',
  ),
  p(
    'status.blockedCompleteDesc',
    'Goal is complete.',
    'Das Ziel ist abgeschlossen.',
    'L’objectif est terminé.',
  ),
  p(
    'status.kickoffToday',
    'Kickoff is today — protect the first block.',
    'Start ist heute — schützen Sie den ersten Block.',
    'Le coup d’envoi est aujourd’hui — protégez le premier bloc.',
  ),
  p(
    'status.onPace',
    'On pace and free of timeline conflicts.',
    'Im Zeitplan und frei von Konflikten.',
    'Dans les temps et sans conflit de calendrier.',
  ),
  p(
    'status.timelineAttention',
    'Timeline validation needs attention.',
    'Die Zeitplanprüfung erfordert Aufmerksamkeit.',
    'La validation du calendrier demande votre attention.',
  ),
  p('quadrant.q1Label', 'Do First', 'Sofort erledigen', 'À faire en premier'),
  p('quadrant.q2Label', 'Schedule', 'Einplanen', 'Planifier'),
  p('quadrant.q3Label', 'Delegate', 'Delegieren', 'Déléguer'),
  p('quadrant.q4Label', 'Eliminate', 'Eliminieren', 'Éliminer'),
  p('quadrant.q1Full', 'Q1 — Do First', 'Q1 — Sofort erledigen', 'Q1 — À faire en premier'),
  p('quadrant.q2Full', 'Q2 — Schedule', 'Q2 — Einplanen', 'Q2 — Planifier'),
  p('quadrant.q3Full', 'Q3 — Delegate', 'Q3 — Delegieren', 'Q3 — Déléguer'),
  p('quadrant.q4Full', 'Q4 — Eliminate', 'Q4 — Eliminieren', 'Q4 — Éliminer'),
  p('quadrant.q1Desc', 'Urgent & Important', 'Dringend & wichtig', 'Urgent et important'),
  p('quadrant.q2Desc', 'Important, Not Urgent', 'Wichtig, nicht dringend', 'Important, non urgent'),
  p('quadrant.q3Desc', 'Urgent, Not Important', 'Dringend, nicht wichtig', 'Urgent, non important'),
  p('quadrant.q4Desc', 'Neither', 'Weder noch', 'Ni l’un ni l’autre'),
  p('task.reviewReport', 'Review the report', 'Bericht prüfen', 'Examiner le rapport'),
  p('task.callClient', 'Call the client', 'Kunde anrufen', 'Appeler le client'),
  p('task.writeReport', 'Write the report', 'Bericht schreiben', 'Rédiger le rapport'),
  p('task.sendEmail', 'Send an email', 'E-Mail senden', 'Envoyer un e-mail'),
  p('task.bookMeeting', 'Book a meeting', 'Meeting buchen', 'Planifier une réunion'),
  p('task.newTask', 'New task', 'Neue Aufgabe', 'Nouvelle tâche'),
  p('task.addTask', 'Add task', 'Aufgabe hinzufügen', 'Ajouter une tâche'),
  p('disruption.sickness', 'Sickness', 'Krankheit', 'Maladie'),
  p('disruption.personalEvent', 'Personal event', 'Persönliches Ereignis', 'Événement personnel'),
  p('disruption.travel', 'Travel / away', 'Reise / unterwegs', 'Déplacement / absent'),
  p('disruption.workload', 'Heavier workload', 'Höhere Arbeitslast', 'Charge de travail accrue'),
  p('disruption.other', 'Other disruption', 'Sonstige Störung', 'Autre imprévu'),
  p('pomodoro.focus', 'Focus Session', 'Fokus-Sitzung', 'Session de concentration'),
  p('pomodoro.shortBreak', 'Short Break', 'Kurze Pause', 'Courte pause'),
  p('pomodoro.longBreak', 'Long Break', 'Lange Pause', 'Longue pause'),
  p(
    'pomodoro.focusBlock',
    'DeepWork focus block',
    'DeepWork-Fokusblock',
    'bloc de concentration DeepWork',
  ),
  p('pomodoro.session', 'Pomodoro session', 'Pomodoro-Sitzung', 'session Pomodoro'),

  // ── Goal extraction themes ───────────────────────────────────────────────
  p(
    'theme.ship',
    'Ship the next product milestone',
    'Den nächsten Produktmeilenstein ausliefern',
    'Livrer le prochain jalon produit',
  ),
  p(
    'theme.craft',
    'Publish a substantial piece of work',
    'Ein bedeutendes Werk veröffentlichen',
    'Publier un travail substantiel',
  ),
  p(
    'theme.learn',
    'Complete a focused learning milestone',
    'Einen fokussierten Lernmeilenstein abschließen',
    'Terminer un jalon d’apprentissage ciblé',
  ),
  p(
    'theme.client',
    'Deliver high-trust client outcomes',
    'Vertrauenswürdige Kundenergebnisse liefern',
    'Livrer des résultats clients à forte confiance',
  ),
  p(
    'theme.strategy',
    'Clarify strategy and make the key decision',
    'Strategie klären und die Schlüsselentscheidung treffen',
    'Clarifier la stratégie et prendre la décision clé',
  ),
  p(
    'theme.career',
    'Invest in professional growth',
    'In die berufliche Entwicklung investieren',
    'Investir dans la croissance professionnelle',
  ),
  p(
    'theme.contain',
    'Contain shallow work and protect focus',
    'Flache Arbeit begrenzen und Fokus schützen',
    'Contenir le travail superficiel et protéger la concentration',
  ),
  p(
    'theme.health',
    'Protect health and physical energy',
    'Gesundheit und körperliche Energie schützen',
    'Protéger la santé et l’énergie physique',
  ),
  p(
    'theme.mind',
    'Make room for reflection and recovery',
    'Raum für Reflexion und Erholung schaffen',
    'Faire place à la réflexion et à la récupération',
  ),
  p(
    'theme.relationships',
    'Protect time for people who matter',
    'Zeit für wichtige Menschen schützen',
    'Protéger du temps pour les personnes qui comptent',
  ),
  p(
    'theme.finance',
    'Bring personal finances into order',
    'Persönliche Finanzen in Ordnung bringen',
    'Mettre de l’ordre dans les finances personnelles',
  ),
  p(
    'theme.home',
    'Reset and maintain the home base',
    'Das Zuhause zurücksetzen und pflegen',
    'Réinitialiser et entretenir le foyer',
  ),
  p(
    'theme.creative',
    'Nourish a personal creative practice',
    'Eine persönliche kreative Praxis pflegen',
    'Nourrir une pratique créative personnelle',
  ),
  p(
    'theme.commitments',
    'Finish the most important open commitments',
    'Die wichtigsten offenen Verpflichtungen abschließen',
    'Terminer les engagements ouverts les plus importants',
  ),
  p(
    'theme.fallback',
    'Finish the most important open commitments',
    'Die wichtigsten offenen Verpflichtungen abschließen',
    'Terminer les engagements ouverts les plus importants',
  ),

  // ── Goal explanations, milestones, cadence notes ─────────────────────────
  p('goal.thisGoal', 'this goal', 'dieses Ziel', 'cet objectif'),
  p('goal.alignStrong', 'Strong', 'Stark', 'Fort'),
  p('goal.alignSteady', 'Steady', 'Stetig', 'Stable'),
  p('goal.alignDrifting', 'Drifting', 'Abdriftend', 'En dérive'),
  p('goal.alignScattered', 'Scattered', 'Verstreut', 'Éparpillé'),
  p(
    'goal.alignStrongReading',
    'Strong focus alignment. Your goals are anchored in high-leverage work, uninterrupted blocks and a visible rhythm.',
    'Starke Fokus-Ausrichtung. Ihre Ziele basieren auf wirksamer Arbeit, ungestörten Blöcken und einem sichtbaren Rhythmus.',
    'Fort alignement de concentration. Vos objectifs reposent sur un travail à fort impact, des blocs ininterrompus et un rythme visible.',
  ),
  p(
    'goal.alignSteadyReading',
    'Steady focus alignment. The direction is clear; protect consistent DeepWork blocks and batch shallow work to raise it.',
    'Stetige Fokus-Ausrichtung. Die Richtung ist klar; schützen Sie regelmäßige DeepWork-Blöcke und bündeln Sie flache Arbeit, um sie zu erhöhen.',
    'Alignement stable. La direction est claire ; protégez des blocs DeepWork réguliers et regroupez le travail superficiel pour l’améliorer.',
  ),
  p(
    'goal.alignDriftingReading',
    'Drifting. Too much of this work is low-leverage or interrupted — narrow the list and schedule one deep-work block first.',
    'Abdriftend. Zu viel dieser Arbeit ist wenig wirksam oder unterbrochen — kürzen Sie die Liste und planen Sie zuerst einen Deep-Work-Block.',
    'En dérive. Trop de ce travail a peu d’impact ou est interrompu — réduisez la liste et planifiez d’abord un bloc de concentration.',
  ),
  p(
    'goal.alignScatteredReading',
    'Scattered. Shallow work and interrupted sessions dominate; contain it in one batch and choose a single high-leverage goal.',
    'Verstreut. Flache Arbeit und unterbrochene Sitzungen dominieren; bündeln Sie sie in einem Block und wählen Sie ein einziges wirksames Ziel.',
    'Éparpillé. Le travail superficiel et les sessions interrompues dominent ; regroupez-les en un lot et choisissez un seul objectif à fort impact.',
  ),
  p(
    'goal.msDefineFinish',
    'Define the finish line for this goal',
    'Die Ziellinie für dieses Ziel definieren',
    'Définir la ligne d’arrivée de cet objectif',
  ),
  p(
    'goal.msProtectFirst',
    'Protect the first deep-work block',
    'Den ersten Deep-Work-Block schützen',
    'Protéger le premier bloc de concentration',
  ),
  p(
    'goal.msReviewClose',
    'Review the result and close the loop',
    'Ergebnis prüfen und den Kreis schließen',
    'Examiner le résultat et boucler la boucle',
  ),
  p(
    'goal.msSetWeekly',
    'Set the weekly outcome and success signal',
    'Wochenergebnis und Erfolgssignal festlegen',
    'Définir le résultat hebdomadaire et le signal de réussite',
  ),
  p(
    'goal.msSprintOne',
    'Complete sprint one and review',
    'Sprint eins abschließen und prüfen',
    'Terminer le premier sprint et faire le point',
  ),
  p(
    'goal.msSprintTwo',
    'Complete sprint two and close the gap',
    'Sprint zwei abschließen und die Lücke schließen',
    'Terminer le deuxième sprint et combler l’écart',
  ),
  p(
    'goal.msChecklistList',
    'List the shallow items that need batching',
    'Die flachen Punkte auflisten, die gebündelt werden müssen',
    'Lister les éléments superficiels à regrouper',
  ),
  p(
    'goal.msChecklistClear',
    'Clear the batch in one protected slot',
    'Das Paket in einem geschützten Zeitfenster erledigen',
    'Traiter le lot dans un créneau protégé',
  ),
  p(
    'goal.msChecklistClose',
    'Close the list and return to deep work',
    'Die Liste schließen und zur Deep Work zurückkehren',
    'Clore la liste et revenir au travail profond',
  ),
  p(
    'goal.msDefineSignal',
    'Define the finish line and success signal',
    'Ziellinie und Erfolgssignal definieren',
    'Définir la ligne d’arrivée et le signal de réussite',
  ),
  p(
    'goal.msMidpointCheckpoint',
    'Reach the midpoint checkpoint',
    'Den Zwischenprüfpunkt erreichen',
    'Atteindre le point de contrôle intermédiaire',
  ),
  p(
    'goal.msReviewOutcome',
    'Review the outcome and close the loop',
    'Ergebnis prüfen und den Kreis schließen',
    'Examiner le résultat et boucler la boucle',
  ),
  p(
    'goal.msReviewProgress',
    'Review progress and clear the next blocker',
    'Fortschritt prüfen und den nächsten Blocker beseitigen',
    'Examiner la progression et lever le prochain obstacle',
  ),
  p(
    'goal.msCaptureWorked',
    'Close the loop and capture what worked',
    'Den Kreis schließen und festhalten, was funktioniert hat',
    'Boucler la boucle et noter ce qui a fonctionné',
  ),
  p(
    'goal.msSprintOneReview',
    'Complete and review sprint one',
    'Sprint eins abschließen und prüfen',
    'Terminer et examiner le premier sprint',
  ),
  p(
    'goal.msSprintTwoReview',
    'Complete and review sprint two',
    'Sprint zwei abschließen und prüfen',
    'Terminer et examiner le deuxième sprint',
  ),
  p(
    'goal.msSubjectFinish',
    'Define the finish line for “{subject}”',
    'Die Ziellinie für „{subject}“ definieren',
    'Définir la ligne d’arrivée de « {subject} »',
  ),
  p(
    'goal.msSubjectWeekly',
    'Set the weekly outcome for “{subject}”',
    'Das Wochenergebnis für „{subject}“ festlegen',
    'Définir le résultat hebdomadaire de « {subject} »',
  ),
  p(
    'goal.msSubjectMidpoint',
    'Reach the midpoint of “{subject}”',
    'Die Mitte von „{subject}“ erreichen',
    'Atteindre le milieu de « {subject} »',
  ),
  p(
    'goal.msSubjectFirstStep',
    'List the first concrete step for “{subject}”',
    'Den ersten konkreten Schritt für „{subject}“ auflisten',
    'Lister la première étape concrète de « {subject} »',
  ),
  p(
    'goal.msWorkChecklist',
    'Work through the checklist without switching',
    'Die Checkliste ohne Unterbrechung abarbeiten',
    'Parcourir la liste sans changer de tâche',
  ),
  p(
    'goal.msVerifyOutcome',
    'Verify the outcome and close the loop',
    'Ergebnis überprüfen und den Kreis schließen',
    'Vérifier le résultat et boucler la boucle',
  ),
  p(
    'goal.noteDaily',
    'Daily touchpoint',
    'Täglicher Anknüpfungspunkt',
    'Point de contact quotidien',
  ),
  p('goal.noteMonthly', 'Monthly checkpoint', 'Monatlicher Prüfpunkt', 'Point de contrôle mensuel'),
  p(
    'goal.noteTwoBlocks',
    '2 deep-work blocks per week',
    '2 Deep-Work-Blöcke pro Woche',
    '2 blocs de concentration profonde par semaine',
  ),
  p(
    'goal.noteChecklist',
    'Batch the shallow items into one checklist, then keep the rest of the day for deep work.',
    'Bündeln Sie die flachen Punkte in einer Checkliste und behalten Sie den Rest des Tages für Deep Work.',
    'Regroupez les éléments superficiels dans une liste, puis gardez le reste de la journée pour le travail profond.',
  ),
  p('goal.whyAnchored', 'Anchored by', 'Verankert durch', 'Ancré par'),
  p('goal.whyOpenTask', 'open task', 'offene Aufgabe', 'tâche ouverte'),
  p('goal.whyOpenTasks', 'open tasks', 'offene Aufgaben', 'tâches ouvertes'),
  p(
    'goal.whyDoneTask',
    'recently completed task',
    'kürzlich abgeschlossene Aufgabe',
    'tâche récemment terminée',
  ),
  p(
    'goal.whyDoneTasks',
    'recently completed tasks',
    'kürzlich abgeschlossene Aufgaben',
    'tâches récemment terminées',
  ),
  p('goal.whyFocusSession', 'focus session', 'Fokus-Sitzung', 'session de concentration'),
  p('goal.whyFocusSessions', 'focus sessions', 'Fokus-Sitzungen', 'sessions de concentration'),
  p('goal.whyNote', 'note', 'Notiz', 'note'),
  p('goal.whyNotes', 'notes', 'Notizen', 'notes'),
  p('goal.whyHabit', 'habit', 'Gewohnheit', 'habitude'),
  p('goal.whyHabits', 'habits', 'Gewohnheiten', 'habitudes'),
  p('goal.whyPlannedBlock', 'planned block', 'geplanter Block', 'bloc planifié'),
  p('goal.whyPlannedBlocks', 'planned blocks', 'geplante Blöcke', 'blocs planifiés'),
  p(
    'goal.whyBatching',
    'Batching it protects deep-work hours from fragmentation.',
    'Durch Bündelung bleiben Deep-Work-Stunden vor Zersplitterung geschützt.',
    'Le regroupement protège les heures de travail profond contre la fragmentation.',
  ),
  p(
    'goal.whyFallback',
    'These open commitments do not fit a named theme yet, so they are grouped by leverage.',
    'Diese offenen Verpflichtungen passen noch zu keinem Thema und werden daher nach Wirkung gruppiert.',
    'Ces engagements ouverts ne correspondent pas encore à un thème et sont donc regroupés par impact.',
  ),
  p(
    'goal.whyPersonal',
    'Protecting time for it keeps personal priorities from being crowded out by work.',
    'Geschützte Zeit dafür verhindert, dass persönliche Prioritäten von der Arbeit verdrängt werden.',
    'Protéger du temps pour cela évite que les priorités personnelles soient évincées par le travail.',
  ),
  p(
    'goal.whyProfessional',
    'Protecting time for it keeps your highest-leverage work moving before shallow tasks fill the day.',
    'Geschützte Zeit dafür hält Ihre wirksamste Arbeit in Bewegung, bevor flache Aufgaben den Tag füllen.',
    'Protéger du temps pour cela fait avancer votre travail le plus utile avant que les tâches superficielles ne remplissent la journée.',
  ),
  p(
    'goal.whyNotesName',
    'Your notes name it:',
    'Ihre Notizen nennen es:',
    'Vos notes le mentionnent :',
  ),

  // ── Progress & charts ────────────────────────────────────────────────────
  p(
    'progress.aheadDesc',
    'Actual velocity is ahead of the planned pace and the projected finish is early.',
    'Das tatsächliche Tempo liegt vor dem geplanten und der prognostizierte Abschluss ist früher.',
    'Le rythme réel dépasse le rythme prévu et la fin projetée est anticipée.',
  ),
  p(
    'progress.onTrackDesc',
    'Progress matches elapsed time and the projected finish lands on or before target.',
    'Der Fortschritt entspricht der verstrichenen Zeit und der prognostizierte Abschluss liegt am oder vor dem Ziel.',
    'La progression correspond au temps écoulé et la fin projetée tombe au plus tard à l’échéance.',
  ),
  p(
    'progress.atRiskDesc',
    'Progress or velocity is slipping; the deadline is at risk without an adjustment.',
    'Fortschritt oder Tempo geraten ins Rutschen; die Frist ist ohne Anpassung gefährdet.',
    'La progression ou le rythme glisse ; l’échéance est menacée sans ajustement.',
  ),
  p(
    'progress.behindDesc',
    'The target date has passed or the projection lands more than a week late.',
    'Das Zieldatum ist überschritten oder die Prognose liegt mehr als eine Woche danach.',
    'La date cible est dépassée ou la projection arrive plus d’une semaine en retard.',
  ),
  p(
    'progress.doneDesc',
    'Every unit of work is complete.',
    'Jede Arbeitseinheit ist abgeschlossen.',
    'Chaque unité de travail est terminée.',
  ),
  p('progress.completed', 'Completed', 'Abgeschlossen', 'Terminé'),
  p('progress.remaining', 'Remaining', 'Verbleibend', 'Restant'),
  p('progress.standaloneTasks', 'Standalone tasks', 'Eigenständige Aufgaben', 'Tâches autonomes'),
  p('progress.otherGoals', 'Other goals', 'Weitere Ziele', 'Autres objectifs'),
  p('progress.units', 'units', 'Einheiten', 'unités'),
  p('progress.unit', 'unit', 'Einheit', 'unité'),
  p('progress.goals', 'goals', 'Ziele', 'objectifs'),
  p('progress.goal', 'goal', 'Ziel', 'objectif'),
  p('progress.blocksDone', 'done', 'erledigt', 'terminés'),
  p('progress.planned', 'planned', 'geplant', 'prévus'),
  p('progress.overdueSuffix', 'is overdue.', 'ist überfällig.', 'est en retard.'),
  p(
    'progress.addBlocksRecommendation',
    'Add action blocks to this goal to project a finish date.',
    'Fügen Sie diesem Ziel Aktionsblöcke hinzu, um ein Abschlussdatum zu prognostizieren.',
    'Ajoutez des blocs d’action à cet objectif pour projeter une date de fin.',
  ),
  p(
    'progress.completeDelivered',
    'Complete — {count} delivered.',
    'Abgeschlossen — {count} geliefert.',
    'Terminé — {count} au total.',
  ),
  p(
    'progress.rescheduleSuggestion',
    'Review the adaptive reschedule below so remaining blocks shift around the disruption.',
    'Prüfen Sie die adaptive Umplanung unten, damit verbleibende Blöcke um die Störung verschoben werden.',
    'Examinez la replanification adaptative ci-dessous pour décaler les blocs restants autour de l’imprévu.',
  ),
  p(
    'progress.deadlineSuggestion',
    'Apply an adaptive reschedule or narrow the scope to recover the deadline.',
    'Wenden Sie eine adaptive Umplanung an oder verkleinern Sie den Umfang, um die Frist zu halten.',
    'Appliquez une replanification adaptative ou réduisez le périmètre pour tenir l’échéance.',
  ),
  p(
    'progress.protectScopeSuggestion',
    'Protect {pace}/week or trim scope so the projection returns to target.',
    'Schützen Sie {pace}/Woche oder kürzen Sie den Umfang, damit die Prognose wieder auf das Ziel zuläuft.',
    'Protégez {pace}/semaine ou réduisez le périmètre pour ramener la projection sur la cible.',
  ),
  p(
    'progress.reestimateSuggestion',
    'Re-estimate the remaining work and split it into smaller 25-minute steps.',
    'Schätzen Sie die verbleibende Arbeit neu und teilen Sie sie in kleinere 25-Minuten-Schritte auf.',
    'Réestimez le travail restant et découpez-le en étapes plus petites de 25 minutes.',
  ),
  p(
    'progress.overdueSuggestion',
    'Move the deadline with adaptive rescheduling or shrink it to a single next action.',
    'Verschieben Sie die Frist mit adaptiver Umplanung oder reduzieren Sie sie auf eine nächste Aktion.',
    'Déplacez l’échéance avec la replanification adaptative ou réduisez-la à une seule prochaine action.',
  ),
  p(
    'progress.logSessionsRecommendation',
    'Log focus sessions or complete a unit to replace the planned pace ({pace}/week) with observed velocity.',
    'Erfassen Sie Fokus-Sitzungen oder schließen Sie eine Einheit ab, um das geplante Tempo ({pace}/Woche) durch beobachtetes Tempo zu ersetzen.',
    'Enregistrez des sessions de concentration ou terminez une unité pour remplacer le rythme prévu ({pace}/semaine) par le rythme observé.',
  ),
  p(
    'progress.rescheduleRemaining',
    'Reschedule the remaining work or narrow the scope.',
    'Planen Sie die verbleibende Arbeit neu oder verkleinern Sie den Umfang.',
    'Replanifiez le travail restant ou réduisez le périmètre.',
  ),
  p(
    'progress.trimOrExtend',
    'trim scope or extend the target to',
    'Umfang kürzen oder das Ziel verlängern bis',
    'réduisez le périmètre ou prolongez la cible jusqu’au',
  ),
  p('progress.keepPace', 'Keep the pace.', 'Halten Sie das Tempo.', 'Gardez le rythme.'),
  p('progress.keepPaceTitle', 'Keep the pace.', 'Halten Sie das Tempo.', 'Gardez le rythme.'),
  p(
    'progress.overrunSuggestion',
    'Re-estimate the remaining work and split it into smaller 25-minute steps.',
    'Schätzen Sie die verbleibende Arbeit neu und teilen Sie sie in kleinere 25-Minuten-Schritte auf.',
    'Réestimez le travail restant et découpez-le en étapes plus petites de 25 minutes.',
  ),

  // ── Check-ins, triggers & tailoring ──────────────────────────────────────
  p(
    'checkin.sessionTitle',
    'Today’s focus plan',
    'Heutiger Fokusplan',
    'Plan de concentration du jour',
  ),
  p(
    'checkin.sessionAllDone',
    'Every block scheduled for today is complete. Close the day with a short shutdown ritual.',
    'Jeder für heute geplante Block ist abgeschlossen. Beenden Sie den Tag mit einem kurzen Abschlussritual.',
    'Tous les blocs prévus aujourd’hui sont terminés. Clôturez la journée par un court rituel de fin.',
  ),
  p('checkin.nextUp', 'Next up', 'Als Nächstes', 'Ensuite'),
  p('checkin.reviewPlan', 'review the plan', 'den Plan prüfen', 'examiner le plan'),
  p(
    'checkin.noBlockTitle',
    'No focus block scheduled today',
    'Heute ist kein Fokusblock geplant',
    'Aucun bloc de concentration prévu aujourd’hui',
  ),
  p(
    'checkin.noBlockBody',
    'Pick the next open action block on Breakdown or start one small step to keep momentum.',
    'Wählen Sie auf „Aufteilung“ den nächsten offenen Aktionsblock oder beginnen Sie mit einem kleinen Schritt, um den Schwung zu halten.',
    'Choisissez le prochain bloc d’action ouvert dans Décomposition ou commencez une petite étape pour garder l’élan.',
  ),
  p('checkin.milestoneTitle', 'Milestone check-in', 'Meilenstein-Rückblick', 'Point sur le jalon'),
  p('checkin.deadlineRiskTitle', 'Deadline risk', 'Fristrisiko', 'Risque d’échéance'),
  p('checkin.scheduleAdapted', 'Schedule adapted', 'Zeitplan angepasst', 'Planning adapté'),
  p('checkin.momentumTitle', 'Momentum is building', 'Der Schwung wächst', 'L’élan s’installe'),
  p(
    'checkin.noCheckinsTitle',
    'No check-ins yet',
    'Noch keine Rückmeldungen',
    'Aucun point de suivi pour l’instant',
  ),
  p(
    'checkin.noCheckinsBody',
    'Track a goal or finish a focus session and proactive check-ins will appear here as your plan takes shape.',
    'Verfolgen Sie ein Ziel oder schließen Sie eine Fokus-Sitzung ab, dann erscheinen hier proaktive Rückmeldungen, sobald Ihr Plan Form annimmt.',
    'Suivez un objectif ou terminez une session de concentration et des points de suivi proactifs apparaîtront ici au fil de votre plan.',
  ),
  p(
    'checkin.weeklyTitle',
    'Weekly progress check-in',
    'Wöchentlicher Fortschrittsrückblick',
    'Point hebdomadaire sur la progression',
  ),
  p('checkin.dailyTitle', 'Daily check-in', 'Täglicher Rückblick', 'Point quotidien'),
  p('checkin.startTitle', 'Start', 'Starten', 'Démarrer'),
  p('checkin.deepWorkBlock', 'deep-work block', 'Deep-Work-Block', 'bloc de travail profond'),
  p(
    'checkin.openBreakdown',
    'Open Breakdown and pick the next open action block.',
    'Öffnen Sie „Aufteilung“ und wählen Sie den nächsten offenen Aktionsblock.',
    'Ouvrez Décomposition et choisissez le prochain bloc d’action ouvert.',
  ),
  p(
    'checkin.nextOpenStep',
    'next open step',
    'nächster offener Schritt',
    'prochaine étape ouverte',
  ),
  p('checkin.dueToday', 'due today', 'heute fällig', 'échéance aujourd’hui'),
  p(
    'checkin.noTargetDate',
    'no target date yet',
    'noch kein Zieldatum',
    'pas encore de date cible',
  ),
  p(
    'checkin.weeklyCadenceReason',
    'Weekly check-in cadence.',
    'Wöchentlicher Rückblickrhythmus.',
    'Rythme de point hebdomadaire.',
  ),
  p(
    'checkin.dailyCadenceReason',
    'Daily check-in cadence.',
    'Täglicher Rückblickrhythmus.',
    'Rythme de point quotidien.',
  ),
  p(
    'checkin.plannedFocusReason',
    'Planned focus block on today’s breakdown.',
    'Geplanter Fokusblock in der heutigen Aufteilung.',
    'Bloc de concentration prévu dans la décomposition du jour.',
  ),
  p(
    'checkin.noFocusRestReason',
    'No focus block is scheduled for the rest of today.',
    'Für den Rest des Tages ist kein Fokusblock geplant.',
    'Aucun bloc de concentration n’est prévu pour le reste de la journée.',
  ),
  p('checkin.sessionStartKind', 'Session start', 'Sitzungsstart', 'Début de session'),
  p('checkin.milestoneKind', 'Milestone check-in', 'Meilenstein-Rückblick', 'Point sur le jalon'),
  p('checkin.deadlineRiskKind', 'Deadline risk', 'Fristrisiko', 'Risque d’échéance'),
  p(
    'checkin.evidenceReason',
    'Evidence-based strategy for deep work.',
    'Evidenzbasierte Strategie für konzentriertes Arbeiten.',
    'Stratégie fondée sur les preuves pour le travail profond.',
  ),
  p(
    'checkin.keepRoutine',
    'Keep this routine',
    'Diese Routine beibehalten',
    'Conserver cette routine',
  ),
  p(
    'checkin.keepRoutineReason',
    'current settings stay unchanged.',
    'die aktuellen Einstellungen bleiben unverändert.',
    'les paramètres actuels restent inchangés.',
  ),
  p(
    'routine.setupTitle',
    'Setup ritual & single-task workspace',
    'Einrichtungsritual & Einzelaufgaben-Arbeitsplatz',
    'Rituel de préparation et espace mono-tâche',
  ),
  p('routine.recoveryBreak', 'Recovery break', 'Erholungspause', 'Pause de récupération'),
  p(
    'routine.shutdownTitle',
    'Shutdown ritual & done list',
    'Abschlussritual & Erledigt-Liste',
    'Rituel de clôture et liste des réalisations',
  ),
  p(
    'routine.oneTaskOnly',
    'One task only; capture stray thoughts instead of switching.',
    'Nur eine Aufgabe; notieren Sie spontane Gedanken, statt zu wechseln.',
    'Une seule tâche ; notez les pensées parasites au lieu de changer de tâche.',
  ),
  p(
    'routine.oneTaskTabs',
    'One task only; close extra tabs before starting.',
    'Nur eine Aufgabe; schließen Sie vor dem Start zusätzliche Tabs.',
    'Une seule tâche ; fermez les onglets supplémentaires avant de commencer.',
  ),
  p(
    'routine.breakAway',
    'Stand up, look away and reset attention before the next block.',
    'Stehen Sie auf, schauen Sie weg und richten Sie die Aufmerksamkeit vor dem nächsten Block neu aus.',
    'Levez-vous, regardez au loin et réinitialisez votre attention avant le bloc suivant.',
  ),
  p(
    'routine.breakWater',
    'Stand up, look away, water — shallow work waits for its window.',
    'Aufstehen, wegschauen, Wasser — flache Arbeit wartet auf ihr Zeitfenster.',
    'Levez-vous, regardez au loin, buvez de l’eau — le travail superficiel attend son créneau.',
  ),

  // ── Adaptive rescheduling ────────────────────────────────────────────────
  p(
    'reschedule.noChanges',
    'No schedule changes were needed.',
    'Es waren keine Zeitplanänderungen nötig.',
    'Aucune modification du planning n’était nécessaire.',
  ),
  p(
    'reschedule.refreshed',
    'Schedule refreshed for the adapted window.',
    'Zeitplan für das angepasste Zeitfenster aktualisiert.',
    'Planning actualisé pour la fenêtre adaptée.',
  ),
  p(
    'reschedule.newBlockNote',
    'New action block added by the extended breakdown.',
    'Neuer Aktionsblock durch die erweiterte Aufteilung hinzugefügt.',
    'Nouveau bloc d’action ajouté par la décomposition prolongée.',
  ),
  p('reschedule.focusDaysLost', 'focus day', 'Fokustag', 'jour de concentration'),
  p(
    'reschedule.remainingWindow',
    'from the remaining window.',
    'aus dem verbleibenden Zeitfenster.',
    'de la fenêtre restante.',
  ),
  p(
    'reschedule.reducesCapacity',
    'reduces capacity to',
    'reduziert die Kapazität auf',
    'réduit la capacité à',
  ),
  p('reschedule.andRemoves', 'and removes', 'und entfernt', 'et retire'),
  p('reschedule.removes', 'removes', 'entfernt', 'retire'),
  p(
    'reschedule.targetPassed',
    'Target date passed {days} ago.',
    'Das Zieldatum lag vor {days} zurück.',
    'La date cible est dépassée depuis {days}.',
  ),
  p(
    'reschedule.atCurrentPace',
    'At the current pace, completion projects to',
    'Beim aktuellen Tempo wird der Abschluss prognostiziert auf',
    'Au rythme actuel, la fin est projetée au',
  ),
  p(
    'reschedule.afterOriginalTarget',
    'after the original target',
    'nach dem ursprünglichen Ziel',
    'après la cible initiale',
  ),
  p(
    'reschedule.remainingNeeds',
    'Remaining work needs {days} to stay realistic.',
    'Die verbleibende Arbeit benötigt {days}, um realistisch zu bleiben.',
    'Le travail restant nécessite {days} pour rester réaliste.',
  ),
  p(
    'reschedule.windowExtended',
    'Window extended by',
    'Zeitfenster verlängert um',
    'Fenêtre prolongée de',
  ),
  p(
    'reschedule.windowShortened',
    'Window shortened by',
    'Zeitfenster verkürzt um',
    'Fenêtre raccourcie de',
  ),
  p('reschedule.startsLater', 'starts', 'beginnt', 'commence'),
  p('reschedule.later', 'later', 'später', 'plus tard'),
  p('reschedule.earlier', 'earlier', 'früher', 'plus tôt'),
  p(
    'reschedule.sessionsReplaced',
    're-placed around the disruption',
    'rund um die Störung neu platziert',
    'replacées autour de l’imprévu',
  ),
  p(
    'reschedule.deadlinePassed',
    'Deadline passed {days} ago — moved to the next available day',
    'Frist lag vor {days} zurück — auf den nächsten verfügbaren Tag verschoben',
    'Échéance dépassée depuis {days} — déplacée au prochain jour disponible',
  ),
  p(
    'reschedule.lostToDisruption',
    'lost to disruption — deadline moved from',
    'durch Störung verloren — Frist verschoben von',
    'perdus à cause de l’imprévu — échéance déplacée de',
  ),
  p('reschedule.to', 'to', 'auf', 'à'),
  p('reschedule.goalRescheduled', 'rescheduled', 'neu geplant', 'replanifié'),
  p('reschedule.taskDeadlineMoved', 'moved', 'verschoben', 'déplacée'),
  p(
    'reschedule.focusDaysReservedNow',
    'Reserved focus time is now',
    'Reservierte Fokuszeit beträgt jetzt',
    'Le temps de concentration réservé est maintenant de',
  ),
  p('reschedule.minutesSuffix', 'minutes.', 'Minuten.', 'minutes.'),
  p(
    'goal.chipComplete',
    'Goal is complete.',
    'Das Ziel ist abgeschlossen.',
    'L’objectif est terminé.',
  ),
  p(
    'goal.chipTargetPassed',
    'The target date passed on {date}.',
    'Das Zieldatum ist am {date} verstrichen.',
    'La date cible du {date} est dépassée.',
  ),
  p('goal.chipStartsOn', 'Starts on {date}.', 'Beginnt am {date}.', 'Commence le {date}.'),
  p(
    'goal.chipBehind',
    'Behind schedule: {progress}% done against {expected}% expected by today.',
    'Im Rückstand: {progress}% erledigt gegenüber {expected}% bis heute erwartet.',
    'En retard : {progress}% terminé contre {expected}% attendu à ce jour.',
  ),
  p(
    'goal.chipKickoffToday',
    'Kickoff is today — protect the first block.',
    'Start ist heute – schützen Sie den ersten Block.',
    'Le démarrage est aujourd’hui — protégez le premier bloc.',
  ),
  p(
    'goal.chipOnPace',
    'On pace and free of timeline conflicts.',
    'Im Plan und frei von Zeitplankonflikten.',
    'Dans les temps et sans conflit de planning.',
  ),
  p(
    'goal.prioOverdueSince',
    'Overdue since {date}',
    'Überfällig seit {date}',
    'En retard depuis le {date}',
  ),
  p('goal.prioDueTomorrow', 'Due tomorrow', 'Morgen fällig', 'Pour demain'),
  p('goal.prioDueInDays', 'Due in {days} days', 'In {days} Tagen fällig', 'Dans {days} jours'),
  p(
    'goal.prioHighOne',
    '1 high-leverage task linked',
    '1 Aufgabe mit hohem Hebel verknüpft',
    '1 tâche à fort levier liée',
  ),
  p(
    'goal.prioHighMany',
    '{count} high-leverage tasks linked',
    '{count} Aufgaben mit hohem Hebel verknüpft',
    '{count} tâches à fort levier liées',
  ),
  p('goal.prioOpenOne', '1 open task linked', '1 offene Aufgabe verknüpft', '1 tâche ouverte liée'),
  p(
    'goal.prioOpenMany',
    '{count} open tasks linked',
    '{count} offene Aufgaben verknüpft',
    '{count} tâches ouvertes liées',
  ),
  p(
    'goal.prioConflict',
    'timeline conflict to resolve',
    'Zeitplankonflikt zu lösen',
    'conflit de planning à résoudre',
  ),
  p(
    'goal.prioOverlapWarning',
    'overlap warning',
    'Überschneidungswarnung',
    'avertissement de chevauchement',
  ),
  p('goal.prioScheduleWarning', 'schedule warning', 'Zeitplanwarnung', 'avertissement de planning'),
  p(
    'goal.prioFocusAlignment',
    '{percent}% focus alignment',
    '{percent}% Fokus-Ausrichtung',
    '{percent}% d’alignement de concentration',
  ),
  p('goal.noSignal', 'No signal', 'Kein Signal', 'Aucun signal'),
  p(
    'goal.notEnoughSignals',
    'Not enough signals yet. Add tasks, finish focus sessions, write journal notes or paste an activity log to measure focus alignment.',
    'Noch nicht genug Signale. Fügen Sie Aufgaben hinzu, beenden Sie Fokussitzungen, schreiben Sie Tagebuchnotizen oder fügen Sie ein Aktivitätsprotokoll ein, um die Fokus-Ausrichtung zu messen.',
    'Pas encore assez de signaux. Ajoutez des tâches, terminez des sessions de concentration, écrivez des notes de journal ou collez un journal d’activité pour mesurer l’alignement de concentration.',
  ),
  p('goal.whyAnchoredLead', 'Anchored by', 'Verankert durch', 'Ancré par'),
  p('goal.whyNoteLead', 'Your notes name it:', 'Ihre Notizen nennen es:', 'Vos notes le nomment :'),
  p('goal.whyOpenTask', 'open task', 'offene Aufgabe', 'tâche ouverte'),
  p('goal.whyOpenTasks', 'open tasks', 'offene Aufgaben', 'tâches ouvertes'),
  p(
    'goal.whyDoneTask',
    'recently completed task',
    'kürzlich erledigte Aufgabe',
    'tâche récemment terminée',
  ),
  p(
    'goal.whyDoneTasks',
    'recently completed tasks',
    'kürzlich erledigte Aufgaben',
    'tâches récemment terminées',
  ),
  p('goal.whyFocusSession', 'focus session', 'Fokussitzung', 'session de concentration'),
  p('goal.whyFocusSessions', 'focus sessions', 'Fokussitzungen', 'sessions de concentration'),
  p('goal.whyNote', 'note', 'Notiz', 'note'),
  p('goal.whyNotes', 'notes', 'Notizen', 'notes'),
  p('goal.whyHabit', 'habit', 'Gewohnheit', 'habitude'),
  p('goal.whyHabits', 'habits', 'Gewohnheiten', 'habitudes'),
  p('goal.whyPlannedBlock', 'planned block', 'geplanter Block', 'bloc planifié'),
  p('goal.whyPlannedBlocks', 'planned blocks', 'geplante Blöcke', 'blocs planifiés'),
  p(
    'goal.whyShallow',
    'Batching it protects deep-work hours from fragmentation.',
    'Durch Bündeln bleiben Deep-Work-Stunden vor Zersplitterung geschützt.',
    'Le regrouper protège les heures de travail profond contre la fragmentation.',
  ),
  p(
    'goal.whyFallback',
    'These open commitments do not fit a named theme yet, so they are grouped by leverage.',
    'Diese offenen Verpflichtungen passen noch zu keinem benannten Thema und werden daher nach Hebelwirkung gruppiert.',
    'Ces engagements ouverts ne correspondent encore à aucun thème nommé et sont donc regroupés par levier.',
  ),
  p(
    'goal.whyPersonal',
    'Protecting time for it keeps personal priorities from being crowded out by work.',
    'Wenn Sie Zeit dafür schützen, werden persönliche Prioritäten nicht von der Arbeit verdrängt.',
    'Protéger du temps pour cela empêche le travail d’écraser vos priorités personnelles.',
  ),
  p(
    'goal.whyProfessional',
    'Protecting time for it keeps your highest-leverage work moving before shallow tasks fill the day.',
    'Wenn Sie Zeit dafür schützen, kommt Ihre wirkungsvollste Arbeit voran, bevor flache Aufgaben den Tag füllen.',
    'Protéger du temps pour cela fait avancer votre travail le plus stratégique avant que les tâches superficielles ne remplissent la journée.',
  ),
  p(
    'goal.reviewProgressNext',
    'Review progress and clear the next blocker',
    'Fortschritt prüfen und den nächsten Blocker beseitigen',
    'Examiner les progrès et lever le prochain obstacle',
  ),
  p(
    'goal.closeCaptureWorked',
    'Close the loop and capture what worked',
    'Den Kreis schließen und festhalten, was funktioniert hat',
    'Boucler et noter ce qui a fonctionné',
  ),
  p(
    'goal.reviewOutcome',
    'Review the outcome and close the loop',
    'Ergebnis prüfen und den Kreis schließen',
    'Examiner le résultat et boucler',
  ),
  p(
    'goal.directOneBlock',
    'Complete “{subject}” in one DeepWork block',
    '„{subject}“ in einem DeepWork-Block abschließen',
    'Terminer « {subject} » en un bloc DeepWork',
  ),
  p(
    'goal.directBlockScope',
    'Deep-work block {number}: scope and start “{subject}”',
    'Deep-Work-Block {number}: „{subject}“ eingrenzen und starten',
    'Bloc de travail profond {number} : cadrer et commencer « {subject} »',
  ),
  p(
    'goal.directBlockReview',
    'Deep-work block {number}: review and close “{subject}”',
    'Deep-Work-Block {number}: „{subject}“ prüfen und abschließen',
    'Bloc de travail profond {number} : examiner et clore « {subject} »',
  ),
  p(
    'goal.directBlockAdvance',
    'Deep-work block {number}: advance “{subject}”',
    'Deep-Work-Block {number}: „{subject}“ voranbringen',
    'Bloc de travail profond {number} : faire avancer « {subject} »',
  ),
  p(
    'goal.childScope',
    'DeepWork: scope “{subject}”',
    'DeepWork: „{subject}“ eingrenzen',
    'DeepWork : cadrer « {subject} »',
  ),
  p(
    'goal.childProduce',
    'DeepWork: produce “{subject}”',
    'DeepWork: „{subject}“ erstellen',
    'DeepWork : produire « {subject} »',
  ),
  p(
    'goal.childReview',
    'DeepWork: review & close “{subject}”',
    'DeepWork: „{subject}“ prüfen und abschließen',
    'DeepWork : examiner et clore « {subject} »',
  ),
  p(
    'goal.childSingle',
    'DeepWork block: {subject}',
    'DeepWork-Block: {subject}',
    'Bloc DeepWork : {subject}',
  ),
  p('goal.milestoneNumber', 'Milestone {number}', 'Meilenstein {number}', 'Jalon {number}'),
  p('goal.untitledObjective', 'Untitled objective', 'Unbenanntes Ziel', 'Objectif sans titre'),
  p(
    'plan.multiDayBlockOne',
    'Multi-day block · {size} day',
    'Mehrtägiger Block · {size} Tag',
    'Bloc multi-jours · {size} jour',
  ),
  p(
    'plan.multiDayBlockMany',
    'Multi-day block · {size} days',
    'Mehrtägiger Block · {size} Tage',
    'Bloc multi-jours · {size} jours',
  ),
  p('plan.frequencySprint', 'Sprint checkpoint', 'Sprint-Prüfpunkt', 'Point de contrôle de sprint'),
  p(
    'plan.frequencyMilestone',
    'Milestone checkpoint',
    'Meilenstein-Prüfpunkt',
    'Point de contrôle de jalon',
  ),
  p(
    'plan.frequencyDeliverable',
    'Deep-focus deliverable',
    'Tief-Fokus-Ergebnis',
    'Livrable de concentration profonde',
  ),
  p(
    'plan.statusOnTrackDesc',
    'Active inside its dates and free of timeline conflicts.',
    'Innerhalb der Daten aktiv und frei von Zeitplankonflikten.',
    'Actif dans ses dates et sans conflit de planning.',
  ),
  p(
    'plan.statusAtRiskDesc',
    'A child date sits outside parent bounds or an overlap needs a decision.',
    'Ein Unterdatum liegt außerhalb der übergeordneten Grenzen oder eine Überschneidung braucht eine Entscheidung.',
    'Une date enfant sort des limites du parent ou un chevauchement demande une décision.',
  ),
  p(
    'plan.statusBlockedDesc',
    'A session collision, broken dependency, invalid range or passed target date blocks progress.',
    'Eine Sitzungskollision, defekte Abhängigkeit, ungültiger Bereich oder verstrichenes Zieldatum blockiert den Fortschritt.',
    'Une collision de session, une dépendance cassée, une plage invalide ou une date cible dépassée bloque la progression.',
  ),
  p(
    'plan.statusScheduledDesc',
    'Dated and time-blocked, starting today or later.',
    'Datiert und zeitlich geblockt, ab heute oder später.',
    'Daté et réservé dans le temps, à partir d’aujourd’hui ou plus tard.',
  ),
  p(
    'plan.statusDoneDesc',
    'Completed action block or milestone.',
    'Abgeschlossener Aktionsblock oder Meilenstein.',
    'Bloc d’action ou jalon terminé.',
  ),
  p('plan.labelTimeBoxed', 'Time-boxed sprints', 'Zeitbox-Sprints', 'Sprints chronométrés'),
  p('plan.labelMilestoneBased', 'Milestone-based', 'Meilensteinbasiert', 'Basé sur les jalons'),
  p(
    'plan.labelDependencyDriven',
    'Dependency-driven',
    'Abhängigkeitsgesteuert',
    'Guidé par les dépendances',
  ),
  p('plan.labelChecklist', 'Sequential checklist', 'Sequentielle Checkliste', 'Liste séquentielle'),
  p(
    'plan.labelDirectDaily',
    'Direct daily action blocks',
    'Direkte tägliche Aktionsblöcke',
    'Blocs d’action quotidiens directs',
  ),
  p(
    'plan.labelDirectMultiDay',
    'Direct multi-day action blocks',
    'Direkte mehrtägige Aktionsblöcke',
    'Blocs d’action multi-jours directs',
  ),
  p('plan.chipCompleted', 'Completed.', 'Abgeschlossen.', 'Terminé.'),
  p(
    'plan.chipTargetPassed',
    'Target date passed on {date}.',
    'Zieldatum am {date} verstrichen.',
    'Date cible dépassée le {date}.',
  ),
  p(
    'plan.chipKickoffToday',
    'Kickoff is today.',
    'Start ist heute.',
    'Le démarrage est aujourd’hui.',
  ),
  p(
    'plan.chipScheduledStart',
    'Scheduled to start {date}.',
    'Geplant für Start am {date}.',
    'Planifié pour commencer le {date}.',
  ),
  p(
    'plan.chipActiveInside',
    'Active inside {start} to {end}.',
    'Aktiv zwischen {start} und {end}.',
    'Actif du {start} au {end}.',
  ),
  p(
    'plan.chipAllDone',
    'All action blocks are complete.',
    'Alle Aktionsblöcke sind abgeschlossen.',
    'Tous les blocs d’action sont terminés.',
  ),
  p(
    'plan.chipKickoffProtected',
    'Kickoff is today — every action block has a protected slot.',
    'Start ist heute – jeder Aktionsblock hat einen geschützten Slot.',
    'Le démarrage est aujourd’hui — chaque bloc d’action a un créneau protégé.',
  ),
  p(
    'plan.chipActionDone',
    '{done} of {total} action blocks done; timeline is conflict-free.',
    '{done} von {total} Aktionsblöcken erledigt; Zeitplan ohne Konflikte.',
    '{done} blocs d’action sur {total} terminés ; planning sans conflit.',
  ),
  p(
    'validate.goalDatesReal',
    'Start Date and End Date must be real calendar days.',
    'Start- und Enddatum müssen echte Kalendertage sein.',
    'Les dates de début et de fin doivent être de vrais jours calendaires.',
  ),
  p(
    'validate.goalEndBefore',
    'End Date ({end}) is before Start Date ({start}).',
    'Enddatum ({end}) liegt vor dem Startdatum ({start}).',
    'La date de fin ({end}) précède la date de début ({start}).',
  ),
  p(
    'validate.goalMoveDates',
    'Move End Date to {start} or later, or move Start Date to {end} or earlier.',
    'Verschieben Sie das Enddatum auf {start} oder später oder das Startdatum auf {end} oder früher.',
    'Déplacez la date de fin au {start} ou après, ou la date de début au {end} ou avant.',
  ),
  p(
    'validate.goalChooseRealDates',
    'Choose valid Start Date and End Date values.',
    'Wählen Sie gültige Start- und Enddaten.',
    'Choisissez des dates de début et de fin valides.',
  ),
  p(
    'validate.goalParentCycle',
    'The parent chain loops back to “{name}”.',
    'Die Elternkette läuft zu „{name}“ zurück.',
    'La chaîne parentale boucle sur « {name} ».',
  ),
  p(
    'validate.goalParentCycleSuggestion',
    'Choose a parent outside this goal’s own branch, or set Relational Parent ID to null.',
    'Wählen Sie ein übergeordnetes Ziel außerhalb dieses Zweigs oder setzen Sie die relationale Parent-ID auf null.',
    'Choisissez un parent hors de cette branche ou réglez l’ID parent relationnel sur null.',
  ),
  p(
    'validate.goalParentMissing',
    'Parent goal {id} no longer exists.',
    'Übergeordnetes Ziel {id} existiert nicht mehr.',
    'L’objectif parent {id} n’existe plus.',
  ),
  p(
    'validate.goalParentMissingSuggestion',
    'Set Relational Parent ID to null or choose an existing goal.',
    'Setzen Sie die relationale Parent-ID auf null oder wählen Sie ein vorhandenes Ziel.',
    'Réglez l’ID parent relationnel sur null ou choisissez un objectif existant.',
  ),
  p(
    'validate.goalBlockOutsideOne',
    '1 scheduled DeepWork block falls outside this timeline ({date}).',
    '1 geplanter DeepWork-Block liegt außerhalb dieses Zeitplans ({date}).',
    '1 bloc DeepWork planifié tombe hors de ce planning ({date}).',
  ),
  p(
    'validate.goalBlockOutsideMany',
    '{count} scheduled DeepWork blocks fall outside this timeline ({first} to {last}).',
    '{count} geplante DeepWork-Blöcke liegen außerhalb dieses Zeitplans ({first} bis {last}).',
    '{count} blocs DeepWork planifiés tombent hors de ce planning ({first} au {last}).',
  ),
  p(
    'validate.goalBlockOutsideWiden',
    'Move the blocks inside the window, or widen the dates to {first} to {last}.',
    'Verschieben Sie die Blöcke in das Fenster oder erweitern Sie die Daten auf {first} bis {last}.',
    'Déplacez les blocs dans la fenêtre ou élargissez les dates du {first} au {last}.',
  ),
  p(
    'validate.goalBlockOutsideStart',
    'Move the block inside the window, or start the goal on {date}.',
    'Verschieben Sie den Block in das Fenster oder starten Sie das Ziel am {date}.',
    'Déplacez le bloc dans la fenêtre ou commencez l’objectif le {date}.',
  ),
  p(
    'validate.goalBlockOutsideStartMany',
    'Move the blocks inside the window, or start the goal on {date}.',
    'Verschieben Sie die Blöcke in das Fenster oder starten Sie das Ziel am {date}.',
    'Déplacez les blocs dans la fenêtre ou commencez l’objectif le {date}.',
  ),
  p(
    'validate.goalBlockOutsideExtend',
    'Move the block inside the window, or extend the End Date to {date}.',
    'Verschieben Sie den Block in das Fenster oder erweitern Sie das Enddatum auf {date}.',
    'Déplacez le bloc dans la fenêtre ou prolongez la date de fin au {date}.',
  ),
  p(
    'validate.goalBlockOutsideExtendMany',
    'Move the blocks inside the window, or extend the End Date to {date}.',
    'Verschieben Sie die Blöcke in das Fenster oder erweitern Sie das Enddatum auf {date}.',
    'Déplacez les blocs dans la fenêtre ou prolongez la date de fin au {date}.',
  ),
  p(
    'validate.goalBlockOverlap',
    'DeepWork block {mine} on {date} overlaps “{other}” ({theirs}).',
    'DeepWork-Block {mine} am {date} überschneidet sich mit „{other}“ ({theirs}).',
    'Le bloc DeepWork {mine} du {date} chevauche « {other} » ({theirs}).',
  ),
  p(
    'validate.goalBlockOverlapSuggestion',
    'Move one of the blocks so only one goal owns the slot.',
    'Verschieben Sie einen der Blöcke, damit nur ein Ziel den Slot besitzt.',
    'Déplacez un des blocs pour qu’un seul objectif possède le créneau.',
  ),
  p(
    'validate.goalOutsideParent',
    'Timeline ({start} to {end}) runs outside parent “{parent}” ({pstart} to {pend}).',
    'Zeitplan ({start} bis {end}) liegt außerhalb von Elternziel „{parent}“ ({pstart} bis {pend}).',
    'Le planning ({start} au {end}) sort du parent « {parent} » ({pstart} au {pend}).',
  ),
  p(
    'validate.goalStartsBeforeParent',
    'Starts before parent “{parent}” ({date}).',
    'Beginnt vor dem Elternziel „{parent}“ ({date}).',
    'Commence avant le parent « {parent} » ({date}).',
  ),
  p(
    'validate.goalEndsAfterParent',
    'Ends after parent “{parent}” ({date}).',
    'Endet nach dem Elternziel „{parent}“ ({date}).',
    'Se termine après le parent « {parent} » ({date}).',
  ),
  p(
    'validate.goalFitInsideParent',
    'Fit the goal inside {pstart} to {pend}, or widen “{parent}” to cover {start} to {end}.',
    'Passen Sie das Ziel in {pstart} bis {pend} ein oder erweitern Sie „{parent}“ auf {start} bis {end}.',
    'Insérez l’objectif entre le {pstart} et le {pend}, ou élargissez « {parent} » du {start} au {end}.',
  ),
  p(
    'validate.goalSiblingOverlap',
    'Overlaps sibling “{name}” ({start} to {end}).',
    'Überschneidet sich mit Schwesterziel „{name}“ ({start} bis {end}).',
    'Chevauche l’objectif frère « {name} » ({start} au {end}).',
  ),
  p(
    'validate.goalSiblingSuggestion',
    'Stagger this goal to start on {date}, or nest one under the other.',
    'Verschieben Sie den Start dieses Ziels auf {date} oder verschachteln Sie eines unter dem anderen.',
    'Décalez le début de cet objectif au {date} ou imbriquez l’un sous l’autre.',
  ),
  p(
    'validate.planInvalidRange',
    '“{name}” has an invalid date range ({start} to {end}).',
    '„{name}“ hat einen ungültigen Datumsbereich ({start} bis {end}).',
    '« {name} » a une plage de dates invalide ({start} au {end}).',
  ),
  p(
    'validate.planRealDates',
    'Set real Start Date and End Date values with Start Date on or before End Date.',
    'Setzen Sie echte Start- und Enddaten mit dem Startdatum am oder vor dem Enddatum.',
    'Définissez de vraies dates de début et de fin avec la date de début au plus tard égale à la date de fin.',
  ),
  p(
    'validate.planParentMissing',
    'Parent {parent} for “{name}” no longer exists.',
    'Elternteil {parent} für „{name}“ existiert nicht mehr.',
    'Le parent {parent} de « {name} » n’existe plus.',
  ),
  p(
    'validate.planParentRelink',
    'Link it to goal “{goal}” or an existing parent task.',
    'Verknüpfen Sie es mit Ziel „{goal}“ oder einer vorhandenen übergeordneten Aufgabe.',
    'Liez-le à l’objectif « {goal} » ou à une tâche parente existante.',
  ),
  p(
    'validate.planParentCycle',
    'Parent chain for “{name}” loops back to itself.',
    'Die Elternkette für „{name}“ läuft auf sich selbst zurück.',
    'La chaîne parentale de « {name} » boucle sur elle-même.',
  ),
  p(
    'validate.planParentCycleSuggestion',
    'Choose a parent outside this item’s own branch.',
    'Wählen Sie einen Elternteil außerhalb des eigenen Zweigs dieses Elements.',
    'Choisissez un parent hors de la propre branche de cet élément.',
  ),
  p(
    'validate.planStartsBeforeParent',
    'Starts on {start}, before parent “{parent}” opens on {pstart}.',
    'Beginnt am {start}, bevor Elternteil „{parent}“ am {pstart} öffnet.',
    'Commence le {start}, avant l’ouverture du parent « {parent} » le {pstart}.',
  ),
  p(
    'validate.planEndsAfterParent',
    'Ends on {end}, after parent “{parent}” closes on {pend}.',
    'Endet am {end}, nachdem Elternteil „{parent}“ am {pend} schließt.',
    'Se termine le {end}, après la fermeture du parent « {parent} » le {pend}.',
  ),
  p(
    'validate.planFitInsideParent',
    'Fit it inside {start} to {end}, or widen “{parent}” to cover {istart} to {iend}.',
    'Passen Sie es in {start} bis {end} ein oder erweitern Sie „{parent}“ auf {istart} bis {iend}.',
    'Insérez-le entre le {start} et le {end}, ou élargissez « {parent} » du {istart} au {iend}.',
  ),
  p(
    'validate.planOutsideGoal',
    'Timeline ({start} to {end}) runs outside goal “{goal}” ({gstart} to {gend}).',
    'Zeitplan ({start} bis {end}) liegt außerhalb von Ziel „{goal}“ ({gstart} bis {gend}).',
    'Le planning ({start} au {end}) sort de l’objectif « {goal} » ({gstart} au {gend}).',
  ),
  p(
    'validate.planFitInsideGoal',
    'Fit the item inside {gstart} to {gend}, or widen the goal window.',
    'Passen Sie das Element in {gstart} bis {gend} ein oder erweitern Sie das Zielfenster.',
    'Insérez l’élément entre le {gstart} et le {gend}, ou élargissez la fenêtre de l’objectif.',
  ),
  p(
    'validate.planSelfDependency',
    '“{name}” depends on itself.',
    '„{name}“ hängt von sich selbst ab.',
    '« {name} » dépend d’elle-même.',
  ),
  p(
    'validate.planSelfDependencySuggestion',
    'Remove the self-dependency and order the action blocks by date.',
    'Entfernen Sie die Selbstabhängigkeit und ordnen Sie die Aktionsblöcke nach Datum.',
    'Supprimez l’auto-dépendance et ordonnez les blocs d’action par date.',
  ),
  p(
    'validate.planDependencyMissing',
    'Dependency {id} for “{name}” is missing from the plan.',
    'Abhängigkeit {id} für „{name}“ fehlt im Plan.',
    'La dépendance {id} de « {name} » manque dans le plan.',
  ),
  p(
    'validate.planDependencyMissingSuggestion',
    'Link it to an existing action block or remove the dependency.',
    'Verknüpfen Sie sie mit einem vorhandenen Aktionsblock oder entfernen Sie die Abhängigkeit.',
    'Liez-la à un bloc d’action existant ou supprimez la dépendance.',
  ),
  p(
    'validate.planDependencyCycle',
    'Dependency chain between “{first}” and “{second}” loops.',
    'Die Abhängigkeitskette zwischen „{first}“ und „{second}“ läuft im Kreis.',
    'La chaîne de dépendance entre « {first} » et « {second} » boucle.',
  ),
  p(
    'validate.planDependencyCycleSuggestion',
    'Break the cycle so every action block waits on an earlier one.',
    'Brechen Sie den Zyklus, damit jeder Aktionsblock auf einen früheren wartet.',
    'Brisez le cycle pour que chaque bloc d’action attende un bloc antérieur.',
  ),
  p(
    'validate.planStartsBeforeDependency',
    '“{name}” starts on {start}, before dependency “{dep}” finishes on {end}.',
    '„{name}“ beginnt am {start}, bevor Abhängigkeit „{dep}“ am {end} endet.',
    '« {name} » commence le {start}, avant la fin de la dépendance « {dep} » le {end}.',
  ),
  p(
    'validate.planDependencySuggestion',
    'Start it on {date} or later, after “{dep}” is done.',
    'Starten Sie es am {date} oder später, nachdem „{dep}“ erledigt ist.',
    'Commencez-le le {date} ou plus tard, une fois « {dep} » terminé.',
  ),
  p(
    'validate.planInvalidSessionTime',
    '“{name}” has an invalid Deep-focus session time on {date}.',
    '„{name}“ hat am {date} eine ungültige Tief-Fokus-Sitzungszeit.',
    '« {name} » a une heure de session de concentration profonde invalide le {date}.',
  ),
  p(
    'validate.planSessionTimeSuggestion',
    'Choose a real day and a positive session duration.',
    'Wählen Sie einen echten Tag und eine positive Sitzungsdauer.',
    'Choisissez un vrai jour et une durée de session positive.',
  ),
  p(
    'validate.planSessionOutsideWindow',
    'Session {date} {range} for “{name}” falls outside its {start} to {end} window.',
    'Sitzung {date} {range} für „{name}“ liegt außerhalb ihres Fensters {start} bis {end}.',
    'La session {date} {range} de « {name} » tombe hors de sa fenêtre du {start} au {end}.',
  ),
  p(
    'validate.planSessionOutsideSuggestion',
    'Keep the session between {start} and {end}, or widen the dates.',
    'Halten Sie die Sitzung zwischen {start} und {end} oder erweitern Sie die Daten.',
    'Gardez la session entre le {start} et le {end}, ou élargissez les dates.',
  ),
  p(
    'validate.planSessionBlockOverlap',
    'Deep-focus session {range} on {date} for “{name}” overlaps an existing planned DeepWork block ({block}).',
    'Tief-Fokus-Sitzung {range} am {date} für „{name}“ überschneidet sich mit einem vorhandenen geplanten DeepWork-Block ({block}).',
    'La session de concentration profonde {range} du {date} pour « {name} » chevauche un bloc DeepWork planifié existant ({block}).',
  ),
  p(
    'validate.planSessionBlockSuggestion',
    'Move the session to a free slot or free the existing block.',
    'Verschieben Sie die Sitzung in einen freien Slot oder geben Sie den vorhandenen Block frei.',
    'Déplacez la session vers un créneau libre ou libérez le bloc existant.',
  ),
  p(
    'validate.planSessionOverlap',
    'Deep-focus sessions overlap between “{first}” and “{second}” on {date}: {r1} vs {r2}.',
    'Tief-Fokus-Sitzungen überschneiden sich zwischen „{first}“ und „{second}“ am {date}: {r1} vs. {r2}.',
    'Les sessions de concentration profonde se chevauchent entre « {first} » et « {second} » le {date} : {r1} contre {r2}.',
  ),
  p(
    'validate.planSessionOverlapSuggestion',
    'Move one of the sessions so only one task owns the slot.',
    'Verschieben Sie eine der Sitzungen, damit nur eine Aufgabe den Slot besitzt.',
    'Déplacez une des sessions pour qu’une seule tâche possède le créneau.',
  ),
  p(
    'validate.planUnscheduled',
    'No DeepWork block is reserved for “{name}” between {start} and {end}.',
    'Für „{name}“ ist zwischen {start} und {end} kein DeepWork-Block reserviert.',
    'Aucun bloc DeepWork n’est réservé pour « {name} » entre le {start} et le {end}.',
  ),
  p(
    'validate.planUnscheduledSuggestion',
    'Free a slot in that window or widen the dates.',
    'Geben Sie in diesem Fenster einen Slot frei oder erweitern Sie die Daten.',
    'Libérez un créneau dans cette fenêtre ou élargissez les dates.',
  ),
  p(
    'daily.invalidEstimateSuggestion',
    'Set a positive estimated duration before activating this micro-task.',
    'Legen Sie vor der Aktivierung dieser Mikroaufgabe eine positive geschätzte Dauer fest.',
    'Définissez une durée estimée positive avant d’activer cette micro-tâche.',
  ),
  p(
    'daily.parentSuggestion',
    'Link the session to an existing parent objective before activating it.',
    'Verknüpfen Sie die Sitzung vor der Aktivierung mit einem vorhandenen übergeordneten Ziel.',
    'Liez la session à un objectif parent existant avant de l’activer.',
  ),
  p(
    'daily.selfDependencySuggestion',
    'Remove the self-dependency so the step waits on an earlier task.',
    'Entfernen Sie die Selbstabhängigkeit, damit der Schritt auf eine frühere Aufgabe wartet.',
    'Supprimez l’auto-dépendance pour que l’étape attende une tâche antérieure.',
  ),
  p(
    'daily.missingDependencySuggestion',
    'Link it to an existing micro-task or remove the broken dependency.',
    'Verknüpfen Sie sie mit einer vorhandenen Mikroaufgabe oder entfernen Sie die defekte Abhängigkeit.',
    'Liez-la à une micro-tâche existante ou supprimez la dépendance cassée.',
  ),
  p(
    'daily.invalidWindow',
    '“{name}” has an invalid session window ({date}, {start}–{end}).',
    '„{name}“ hat ein ungültiges Sitzungsfenster ({date}, {start}–{end}).',
    '« {name} » a une fenêtre de session invalide ({date}, {start}–{end}).',
  ),
  p(
    'daily.invalidWindowSuggestion',
    'Set a real date and positive start/end markers inside the day.',
    'Setzen Sie ein echtes Datum und positive Start-/Endmarken innerhalb des Tages.',
    'Définissez une vraie date et des marqueurs de début/fin positifs dans la journée.',
  ),
  p(
    'daily.tooLong',
    '“{name}” is {minutes} minutes long; a micro-task may not exceed {increment} minutes.',
    '„{name}“ dauert {minutes} Minuten; eine Mikroaufgabe darf {increment} Minuten nicht überschreiten.',
    '« {name} » dure {minutes} minutes ; une micro-tâche ne doit pas dépasser {increment} minutes.',
  ),
  p(
    'daily.tooLongSuggestion',
    'Split it into actionable increments of {minutes} minutes or less.',
    'Teilen Sie sie in umsetzbare Schritte von höchstens {minutes} Minuten auf.',
    'Découpez-la en incréments actionnables de {minutes} minutes ou moins.',
  ),
  p(
    'daily.outsideDayWindow',
    '“{name}” ({start}–{end}) sits outside the planner day window.',
    '„{name}“ ({start}–{end}) liegt außerhalb des Tagesfensters des Planers.',
    '« {name} » ({start}–{end}) se trouve hors de la fenêtre journalière du planificateur.',
  ),
  p(
    'daily.outsideDayWindowSuggestion',
    'Shorten today’s objectives or widen the day window in the planner.',
    'Kürzen Sie die heutigen Ziele oder erweitern Sie das Tagesfenster im Planer.',
    'Raccourcissez les objectifs du jour ou élargissez la fenêtre journalière dans le planificateur.',
  ),
  p(
    'daily.sessionOverlap',
    '“{name}” ({start}–{end}) overlaps “{other}” ({otherStart}–{otherEnd}).',
    '„{name}“ ({start}–{end}) überschneidet sich mit „{other}“ ({otherStart}–{otherEnd}).',
    '« {name} » ({start}–{end}) chevauche « {other} » ({otherStart}–{otherEnd}).',
  ),
  p(
    'daily.sessionOverlapSuggestion',
    'Move one session so every micro-task owns its own start/end markers.',
    'Verschieben Sie eine Sitzung, damit jede Mikroaufgabe eigene Start-/Endmarken besitzt.',
    'Déplacez une session pour que chaque micro-tâche possède ses propres marqueurs de début/fin.',
  ),
  p(
    'daily.bufferOverlap',
    '“{name}” starts inside the {buffer}-minute buffer reserved after “{previous}”.',
    '„{name}“ beginnt innerhalb des {buffer}-Minuten-Puffers, der nach „{previous}“ reserviert ist.',
    '« {name} » commence dans le tampon de {buffer} minutes réservé après « {previous} ».',
  ),
  p(
    'daily.bufferOverlapSuggestion',
    'Start it at {time} or later, once the buffer ends.',
    'Starten Sie es um {time} oder später, sobald der Puffer endet.',
    'Commencez-la à {time} ou plus tard, une fois le tampon terminé.',
  ),
  p(
    'daily.continuousLimit',
    'Continuous focus would reach {minutes} minutes at “{name}” without a mandatory {breakMinutes}-minute break (limit {limit} minutes).',
    'Durchgehender Fokus würde bei „{name}“ {minutes} Minuten ohne vorgeschriebene {breakMinutes}-Minuten-Pause erreichen (Grenze {limit} Minuten).',
    'La concentration continue atteindrait {minutes} minutes à « {name} » sans pause obligatoire de {breakMinutes} minutes (limite {limit} minutes).',
  ),
  p(
    'daily.continuousSuggestion',
    'Insert a {breakMinutes}-minute break after at most {limit} minutes of continuous focus.',
    'Fügen Sie nach höchstens {limit} Minuten durchgehendem Fokus eine {breakMinutes}-Minuten-Pause ein.',
    'Insérez une pause de {breakMinutes} minutes après au plus {limit} minutes de concentration continue.',
  ),
  p(
    'daily.sessionMissing',
    'Session {id} does not exist in today’s breakdown.',
    'Sitzung {id} existiert in der heutigen Aufschlüsselung nicht.',
    'La session {id} n’existe pas dans la décomposition du jour.',
  ),
  p(
    'daily.sessionMissingSuggestion',
    'Rebuild the daily breakdown and select an existing step.',
    'Erstellen Sie die tägliche Aufschlüsselung neu und wählen Sie einen vorhandenen Schritt.',
    'Reconstruisez la décomposition quotidienne et sélectionnez une étape existante.',
  ),
  p(
    'daily.reopenSuggestion',
    'Reopen the step before starting it again.',
    'Öffnen Sie den Schritt wieder, bevor Sie ihn erneut starten.',
    'Rouvrez l’étape avant de la redémarrer.',
  ),
  // Generated feedback, routine, progress and check-in copy.
  p('goal.prioDueToday', 'Due today', 'Heute fällig', 'Pour aujourd’hui'),
  p(
    'plan.fallbackOnPaceDesc',
    'Active and on pace.',
    'Aktiv und im Zeitplan.',
    'Actif et dans les temps.',
  ),
  p(
    'plan.fallbackOverlapDesc',
    'Timeline overlap needs review.',
    'Zeitplanüberschneidung muss geprüft werden.',
    'Le chevauchement du planning doit être vérifié.',
  ),
  p(
    'plan.fallbackConflictDesc',
    'Timeline conflict needs attention.',
    'Zeitplankonflikt erfordert Aufmerksamkeit.',
    'Le conflit de planning demande votre attention.',
  ),
  p(
    'plan.fallbackScheduledDesc',
    'Dated and time-blocked.',
    'Datiert und zeitlich geblockt.',
    'Daté et réservé dans le temps.',
  ),
  p('default.disruption', 'Disruption', 'Störung', 'Imprévu'),
  p('signedDays.noTarget', 'No target', 'Kein Ziel', 'Aucune cible'),
  p('signedDays.onTarget', 'On target', 'Im Ziel', 'Dans la cible'),
  p('signedDays.late', '{days}d late', '{days} T. zu spät', '{days} j de retard'),
  p('signedDays.early', '{days}d early', '{days} T. zu früh', '{days} j d’avance'),
  p('env.quietRoom', 'a quiet room', 'einem ruhigen Raum', 'une pièce calme'),
  p('env.homeOffice', 'a home office', 'einem Homeoffice', 'un bureau à domicile'),
  p(
    'env.sharedOffice',
    'a shared office',
    'einem Gemeinschaftsbüro',
    'un espace de travail partagé',
  ),
  p('env.cafe', 'a café', 'einem Café', 'un café'),
  p(
    'env.other',
    'your current workspace',
    'Ihrem aktuellen Arbeitsbereich',
    'votre espace de travail actuel',
  ),
  p('energy.morning', 'morning', 'Morgen', 'matin'),
  p('energy.afternoon', 'afternoon', 'Nachmittag', 'après-midi'),
  p('energy.evening', 'evening', 'Abend', 'soir'),
  p('intensity.gentle', 'gentle', 'sanft', 'douce'),
  p('intensity.balanced', 'balanced', 'ausgewogen', 'équilibrée'),
  p('intensity.ambitious', 'ambitious', 'ehrgeizig', 'ambitieuse'),
  p('energyPeak.morning', 'morning peak', 'Morgen-Hoch', 'pic du matin'),
  p('energyPeak.afternoon', 'afternoon peak', 'Nachmittags-Hoch', 'pic de l’après-midi'),
  p('energyPeak.evening', 'evening peak', 'Abend-Hoch', 'pic du soir'),
  p('feedbackTarget.schedule', 'schedule', 'Zeitplan', 'planification'),
  p('feedbackTarget.energy', 'energy', 'Energie', 'énergie'),
  p('feedbackTarget.environment', 'environment', 'Umgebung', 'environnement'),
  p('feedbackTarget.notifications', 'notifications', 'Benachrichtigungen', 'notifications'),
  p('feedbackTarget.breakdown', 'breakdown', 'Aufschlüsselung', 'décomposition'),
  p('feedbackTarget.routine', 'routine', 'Routine', 'routine'),
  p(
    'feedbackRule.morningTitle',
    'Move the energy peak to the morning',
    'Das Energiehoch auf den Morgen legen',
    'Déplacer le pic d’énergie au matin',
  ),
  p(
    'feedbackRule.morningRationale',
    'Your note points to stronger focus early in the day.',
    'Ihre Notiz deutet auf stärkeren Fokus am Tagesbeginn hin.',
    'Votre note indique une concentration plus forte tôt dans la journée.',
  ),
  p(
    'feedbackRule.afternoonTitle',
    'Move the energy peak to the afternoon',
    'Das Energiehoch auf den Nachmittag legen',
    'Déplacer le pic d’énergie à l’après-midi',
  ),
  p(
    'feedbackRule.afternoonRationale',
    'Your note points to stronger focus in the afternoon.',
    'Ihre Notiz deutet auf stärkeren Fokus am Nachmittag hin.',
    'Votre note indique une concentration plus forte l’après-midi.',
  ),
  p(
    'feedbackRule.eveningTitle',
    'Move the energy peak to the evening',
    'Das Energiehoch auf den Abend legen',
    'Déplacer le pic d’énergie au soir',
  ),
  p(
    'feedbackRule.eveningRationale',
    'Your note points to stronger focus later in the day.',
    'Ihre Notiz deutet auf stärkeren Fokus später am Tag hin.',
    'Votre note indique une concentration plus forte en fin de journée.',
  ),
  p(
    'feedbackRule.shortenTitle',
    'Shorten focus blocks to 25 minutes',
    'Fokusblöcke auf 25 Minuten verkürzen',
    'Raccourcir les blocs de concentration à 25 minutes',
  ),
  p(
    'feedbackRule.shortenRationale',
    'You asked for smaller, easier-to-start blocks.',
    'Sie haben sich kleinere, leichter startbare Blöcke gewünscht.',
    'Vous avez demandé des blocs plus petits et plus faciles à démarrer.',
  ),
  p(
    'feedbackRule.lengthenTitle',
    'Lengthen focus blocks to 50 minutes',
    'Fokusblöcke auf 50 Minuten verlängern',
    'Allonger les blocs de concentration à 50 minutes',
  ),
  p(
    'feedbackRule.lengthenRationale',
    'You asked for longer uninterrupted stretches.',
    'Sie haben sich längere ununterbrochene Abschnitte gewünscht.',
    'Vous avez demandé des séquences ininterrompues plus longues.',
  ),
  p(
    'feedbackRule.breaksTitle',
    'Bring recovery breaks forward',
    'Erholungspausen vorziehen',
    'Avancer les pauses de récupération',
  ),
  p(
    'feedbackRule.breaksRationale',
    'Your note mentions needing recovery sooner.',
    'Ihre Notiz erwähnt, dass Sie früher Erholung brauchen.',
    'Votre note mentionne un besoin de récupération plus tôt.',
  ),
  p(
    'feedbackRule.notificationsTitle',
    'Reduce session-start notifications',
    'Benachrichtigungen zum Sitzungsstart reduzieren',
    'Réduire les notifications de début de session',
  ),
  p(
    'feedbackRule.notificationsRationale',
    'You asked for fewer interruptions from notifications.',
    'Sie haben sich weniger Unterbrechungen durch Benachrichtigungen gewünscht.',
    'Vous avez demandé moins d’interruptions liées aux notifications.',
  ),
  p(
    'feedbackRule.riskLeadTitle',
    'Start deadline-risk reminders earlier',
    'Fristrisiko-Erinnerungen früher starten',
    'Lancer les rappels de risque d’échéance plus tôt',
  ),
  p(
    'feedbackRule.riskLeadRationale',
    'You want more warning before a deadline is at risk.',
    'Sie möchten mehr Vorwarnung, bevor eine Frist gefährdet ist.',
    'Vous voulez plus de préavis avant qu’une échéance ne soit menacée.',
  ),
  p(
    'feedbackRule.batchTitle',
    'Batch shallow work and protect against switching',
    'Flache Arbeit bündeln und vor Wechseln schützen',
    'Regrouper le travail superficiel et se protéger des bascules',
  ),
  p(
    'feedbackRule.batchRationale',
    'Your note mentions shallow work or context switching.',
    'Ihre Notiz erwähnt flache Arbeit oder Kontextwechsel.',
    'Votre note mentionne le travail superficiel ou les changements de contexte.',
  ),
  p(
    'feedbackRule.environmentTitle',
    'Optimise the focus environment',
    'Fokusumgebung optimieren',
    'Optimiser l’environnement de concentration',
  ),
  p(
    'feedbackRule.environmentRationale',
    'Your note mentions the workspace or distractions.',
    'Ihre Notiz erwähnt den Arbeitsplatz oder Ablenkungen.',
    'Votre note mentionne l’espace de travail ou les distractions.',
  ),
  p(
    'feedbackRule.gentleLoadTitle',
    'Right-size the plan to a gentler load',
    'Den Plan auf eine sanftere Last ausrichten',
    'Adapter le plan à une charge plus douce',
  ),
  p(
    'feedbackRule.gentleLoadRationale',
    'Your note suggests the current load feels heavy.',
    'Ihre Notiz legt nahe, dass sich die aktuelle Last schwer anfühlt.',
    'Votre note suggère que la charge actuelle semble lourde.',
  ),
  p(
    'feedbackRule.intensityTitle',
    'Raise planning intensity',
    'Planungsintensität erhöhen',
    'Augmenter l’intensité de planification',
  ),
  p(
    'feedbackRule.intensityRationale',
    'You asked for a more ambitious routine.',
    'Sie haben sich eine ehrgeizigere Routine gewünscht.',
    'Vous avez demandé une routine plus ambitieuse.',
  ),
  p(
    'feedbackRule.weeklyTitle',
    'Switch check-ins to weekly',
    'Rückblicke auf wöchentlich umstellen',
    'Passer les points de suivi à l’hebdomadaire',
  ),
  p(
    'feedbackRule.weeklyRationale',
    'You asked for less frequent check-ins.',
    'Sie haben sich seltenere Rückblicke gewünscht.',
    'Vous avez demandé des points de suivi moins fréquents.',
  ),
  p(
    'feedbackRule.dailyTitle',
    'Keep daily check-ins on',
    'Tägliche Rückblicke aktiviert lassen',
    'Garder les points de suivi quotidiens',
  ),
  p(
    'feedbackRule.dailyRationale',
    'You mentioned wanting regular daily check-ins.',
    'Sie haben erwähnt, dass Sie regelmäßige tägliche Rückblicke möchten.',
    'Vous avez mentionné vouloir des points de suivi quotidiens réguliers.',
  ),
  p(
    'feedbackFallback.scheduleTitle',
    'Try a gentler schedule shape',
    'Eine sanftere Zeitplanform versuchen',
    'Essayer une forme de planning plus douce',
  ),
  p(
    'feedbackFallback.scheduleRationale',
    'Shorter boxes and a gentler daily load make schedule feedback easy to act on.',
    'Kürzere Blöcke und eine sanftere Tageslast machen Zeitplan-Feedback leicht umsetzbar.',
    'Des blocs plus courts et une charge quotidienne plus douce rendent le retour sur le planning facile à appliquer.',
  ),
  p(
    'feedbackFallback.energyTitle',
    'Adjust the recovery threshold',
    'Erholungsschwelle anpassen',
    'Ajuster le seuil de récupération',
  ),
  p(
    'feedbackFallback.energyRationale',
    'Small changes to break timing make energy feedback measurable.',
    'Kleine Änderungen am Pausenzeitpunkt machen Energie-Feedback messbar.',
    'De petits changements au moment des pauses rendent le retour sur l’énergie mesurable.',
  ),
  p(
    'feedbackFallback.environmentTitle',
    'Add environment strategies to your tips',
    'Umgebungsstrategien zu Ihren Tipps hinzufügen',
    'Ajouter des stratégies d’environnement à vos conseils',
  ),
  p(
    'feedbackFallback.environmentRationale',
    'Enabling environment tips turns workspace feedback into concrete setup steps.',
    'Umgebungstipps zu aktivieren macht Arbeitsplatz-Feedback zu konkreten Einrichtungsschritten.',
    'Activer les conseils d’environnement transforme le retour sur l’espace de travail en étapes concrètes.',
  ),
  p(
    'feedbackFallback.notificationsTitle',
    'Tune reminder lead time',
    'Erinnerungsvorlauf abstimmen',
    'Ajuster le délai de rappel',
  ),
  p(
    'feedbackFallback.notificationsRationale',
    'Adjusting reminder lead time changes how early deadline risk reaches you.',
    'Den Erinnerungsvorlauf anzupassen ändert, wie früh Fristrisiken Sie erreichen.',
    'Ajuster le délai de rappel change le moment où le risque d’échéance vous parvient.',
  ),
  p(
    'feedbackFallback.breakdownTitle',
    'Refine focus-block length',
    'Fokusblocklänge verfeinern',
    'Affiner la durée des blocs de concentration',
  ),
  p(
    'feedbackFallback.breakdownRationale',
    'Breakdown feedback is easiest to test with one block-length change.',
    'Aufschlüsselungs-Feedback lässt sich am einfachsten mit einer Änderung der Blocklänge testen.',
    'Le retour sur la décomposition se teste le plus facilement avec un seul changement de durée de bloc.',
  ),
  p(
    'feedbackFallback.routineTitle',
    'Adjust check-in cadence',
    'Rückblick-Rhythmus anpassen',
    'Ajuster la fréquence des points de suivi',
  ),
  p(
    'feedbackFallback.routineRationale',
    'Routine feedback can be tested by changing how often check-ins arrive.',
    'Routine-Feedback lässt sich testen, indem geändert wird, wie oft Rückblicke eintreffen.',
    'Le retour sur la routine se teste en changeant la fréquence d’arrivée des points de suivi.',
  ),
  p(
    'suggestion.batchShallowTitle',
    'Batch shallow work to cut switching costs',
    'Flache Arbeit bündeln, um Wechselkosten zu senken',
    'Regrouper le travail superficiel pour réduire les coûts de bascule',
  ),
  p(
    'suggestion.shrinkBlocksTitle',
    'Shrink the next blocks',
    'Die nächsten Blöcke verkürzen',
    'Raccourcir les prochains blocs',
  ),
  p(
    'suggestion.shrinkBlocksRationale',
    'Some action blocks are taking noticeably longer than estimated; smaller boxes surface variance sooner and keep the breakdown honest.',
    'Manche Aktionsblöcke brauchen deutlich länger als geschätzt; kleinere Blöcke machen Abweichungen schneller sichtbar und halten die Aufschlüsselung ehrlich.',
    'Certains blocs d’action prennent nettement plus de temps que prévu ; des blocs plus petits révèlent plus vite les écarts et gardent la décomposition honnête.',
  ),
  p(
    'suggestion.rightSizeTitle',
    'Right-size the daily plan',
    'Den Tagesplan richtig dimensionieren',
    'Dimensionner le plan quotidien',
  ),
  p(
    'suggestion.enableRiskTitle',
    'Turn deadline-risk notifications back on',
    'Fristrisiko-Benachrichtigungen wieder aktivieren',
    'Réactiver les notifications de risque d’échéance',
  ),
  p(
    'daily.finishDependency',
    'Finish “{name}” before activating this step.',
    'Schließen Sie „{name}“ ab, bevor Sie diesen Schritt aktivieren.',
    'Terminez « {name} » avant d’activer cette étape.',
  ),
];

/** Localised tips catalogue keyed by productivity tip id. */
export interface LocalizedTipData {
  title: string;
  summary: string;
  evidence: string;
  action: string;
}

export const AI_TIP_TRANSLATIONS: Readonly<
  Record<'de-DE' | 'fr-FR', Readonly<Record<string, LocalizedTipData>>>
> = {
  'de-DE': {
    'timebox-first-move': {
      title: 'Den ersten Schritt in ein Zeitfenster setzen',
      summary:
        'Geben Sie dem nächsten Schritt einen festen Block von 25–50 Minuten und hören Sie auf, wenn die Glocke läutet, statt auf Bereitschaft zu warten.',
      evidence:
        'Parkinsons Gesetz: Arbeit dehnt sich auf die verfügbare Zeit aus. Kurze, begrenzte Blöcke senken die Startkosten und machen Fortschritt früher sichtbar.',
      action:
        'Starten Sie den nächsten offenen Schritt als einen Fokusblock und erfassen Sie die tatsächlichen Minuten, damit die Aufteilung ehrlich bleibt.',
    },
    'timebox-big-three': {
      title: 'Höchstens drei Deep-Work-Blöcke pro Tag schützen',
      summary:
        'Wählen Sie die drei Blöcke mit der größten Wirkung auf aktive Ziele, planen Sie sie zuerst und lassen Sie flache Arbeit drumherum passen.',
      evidence:
        'Wenn-dann-Vorsätze („Wenn X, dann tue ich Y um Z“) erhöhen die Umsetzung zuverlässig, während überladene Tagespläne zum Aufgeben einladen.',
      action:
        'Wählen Sie auf „Aufteilung“ die drei wichtigsten offenen Blöcke und halten Sie ihre Startzeiten fest.',
    },
    'environment-single-task-setup': {
      title: 'Den Arbeitsplatz für eine Aufgabe zurücksetzen',
      summary:
        'Telefon außer Reichweite, nur ein Tab oder Dokument offen, Wasser in Reichweite — entfernen Sie vor dem Block den einfachsten Weg zur Ablenkung.',
      evidence:
        'Die Veränderung der Situation ist zuverlässiger als Willenskraft: Weniger Reibung für Fokus und mehr Reibung für Ablenkung verändern das Verhalten, ohne Selbstkontrolle zu verbrauchen.',
      action:
        'Schließen Sie zwei Minuten vor dem nächsten Block zusätzliche Tabs und legen Sie Benachrichtigungen außer Reichweite.',
    },
    'environment-focus-ritual': {
      title: 'Fokus mit einem wiederholbaren Ritual verankern',
      summary:
        'Nutzen Sie jedes Mal dieselbe kurze Abfolge — aufgeräumter Tisch, Kopfhörer, Timer starten — damit Fokus zur konditionierten Reaktion wird.',
      evidence:
        'Die Gewohnheitsforschung (Reiz → Routine → Belohnung) zeigt, dass stabile Kontextreize den Start automatisieren und die Abhängigkeit von Motivation verringern.',
      action:
        'Verknüpfen Sie einen Reiz (Kopfhörer, ein Glas Wasser, den DeepWork-Timer) mit jedem Deep-Work-Block.',
    },
    'switch-batch-shallow': {
      title: 'Flache Arbeit in zwei Zeitfenstern bündeln',
      summary:
        'Erledigen Sie Nachrichten, E-Mails und Administration in zwei begrenzten Fenstern, statt Deep-Work-Blöcke zu zerschneiden.',
      evidence:
        'Forschung zu Aufgabenwechseln (Leroy, 2009): Aufmerksamkeitsreste bleiben nach Unterbrechungen haften, und das Zurückfinden kann viele Minuten dauern — weniger Wechsel erhalten mehr echten Fokus.',
      action:
        'Legen Sie zwei Fenster von 15–25 Minuten für flache Arbeit fest und halten Sie die Blöcke dazwischen wechselfrei.',
    },
    'switch-capture-open-loops': {
      title: 'Offene Schleifen festhalten statt ihnen zu folgen',
      summary:
        'Legen Sie während des Fokus eine Notiz bereit; wenn ein unpassender Gedanke kommt, schreiben Sie ihn auf und kehren Sie zum Block zurück.',
      evidence:
        'Der Zeigarnik-Effekt: Unerledigte Vorhaben bleiben im Gedächtnis aktiv. Sie auszulagern befreit Aufmerksamkeit, ohne sofort auf jeden Gedanken einzugehen.',
      action:
        'Notieren Sie den nächsten ablenkenden Gedanken, statt zu ihm zu wechseln; erledigen Sie ihn im nächsten Fenster für flache Arbeit.',
    },
    'energy-peak-matching': {
      title: 'Die schwerste Arbeit an das Energiehoch legen',
      summary:
        'Planen Sie die anspruchsvollsten Blöcke in Ihre stärksten Stunden und lassen Sie Administration für Phasen mit weniger Energie übrig.',
      evidence:
        'Forschung zu Tageszeit und Chronotyp zeigt, dass Wachheit und exekutive Kontrolle über den Tag schwanken; Nachfrage und Kapazität abzugleichen verbessert die Leistung pro Stunde.',
      action:
        'Verschieben Sie den wichtigsten offenen Schritt in Ihr gewähltes Energiehoch-Zeitfenster.',
    },
    'energy-recover-before-depletion': {
      title: 'Erholen, bevor die Energie erschöpft ist',
      summary:
        'Machen Sie eine kurze Pause, bevor kontinuierlicher Fokus Ihre Pausenschwelle überschreitet, selbst wenn die Arbeit gerade läuft.',
      evidence:
        'Forschung zur Aufmerksamkeitserholung und zu ultradianen Rhythmen zeigt, dass kurze Erholung den langsamen Rückgang der Fokusqualität verhindert.',
      action:
        'Stehen Sie zwischen den Blöcken auf, schauen Sie vom Bildschirm weg und bewegen Sie sich einige Minuten.',
    },
    'energy-sustainable-ceiling': {
      title: 'Eine nachhaltige tägliche Deep-Work-Obergrenze halten',
      summary:
        'Schützen Sie eine wiederholbare Zahl von Fokusstunden, statt mit einem erschöpfenden Marathontag von morgen zu borgen.',
      evidence:
        'Forschung zu bewusster Übung zeigt, dass nachhaltige Verbesserung aus begrenzter, gut erholter täglicher Praxis entsteht und nicht aus gelegentlichen Extremtagen.',
      action:
        'Wenn ein Tag lang wird, stoppen Sie an der nächsten Pause und verschieben Sie restliche Blöcke auf morgen.',
    },
    'recovery-shutdown-ritual': {
      title: 'Den Tag mit einem Abschlussritual beenden',
      summary:
        'Notieren Sie den ersten Block für morgen und eine kurze Erledigt-Liste, damit unerledigte Arbeit nach Feierabend nicht um Aufmerksamkeit konkurriert.',
      evidence:
        'Unerledigte Ziele bleiben mental aktiv, bis ein konkreter Plan existiert; ein Abschlussritual reduziert Grübeln und erleichtert den Wiedereinstieg am nächsten Tag.',
      action:
        'Prüfen Sie vor dem Schließen von DeepWork den ersten offenen Block für morgen und notieren Sie eine Sache, die vorangekommen ist.',
    },
  },
  'fr-FR': {
    'timebox-first-move': {
      title: 'Donner un cadre temporel à la première étape',
      summary:
        'Accordez à l’étape suivante un bloc fixe de 25 à 50 minutes et arrêtez-vous à la sonnerie au lieu d’attendre de vous sentir prêt.',
      evidence:
        'Loi de Parkinson : le travail s’étend pour remplir le temps disponible. Des blocs courts et bornés réduisent le coût du démarrage et rendent les progrès visibles plus tôt.',
      action:
        'Lancez l’étape ouverte suivante comme un seul bloc de concentration, puis notez les minutes réelles pour que la décomposition reste honnête.',
    },
    'timebox-big-three': {
      title: 'Protéger au maximum trois blocs de concentration profonde par jour',
      summary:
        'Choisissez les trois blocs qui font le plus avancer les objectifs actifs, planifiez-les en premier et laissez le travail superficiel s’organiser autour.',
      evidence:
        'Les intentions de mise en œuvre (« quand X, je fais Y à Z ») augmentent nettement le passage à l’action, tandis que les journées surchargées invitent à l’abandon.',
      action:
        'Sélectionnez les trois principaux blocs ouverts dans Décomposition et gardez leurs heures de début fixes.',
    },
    'environment-single-task-setup': {
      title: 'Réinitialiser l’espace de travail pour une seule tâche',
      summary:
        'Téléphone hors de portée, un seul onglet ou document ouvert, de l’eau à portée de main — supprimez le chemin le plus facile vers la distraction avant le bloc.',
      evidence:
        'Modifier la situation est plus fiable que la volonté : moins de friction pour la concentration et plus de friction pour la distraction changent le comportement sans épuiser le self-control.',
      action:
        'Prenez deux minutes avant le prochain bloc pour fermer les onglets en trop et éloigner les notifications.',
    },
    'environment-focus-ritual': {
      title: 'Ancrer la concentration avec un rituel reproductible',
      summary:
        'Utilisez la même courte séquence de repères à chaque fois — bureau dégagé, casque, lancement du minuteur — pour que la concentration devienne une réponse conditionnée.',
      evidence:
        'La recherche sur la boucle de l’habitude (repère → routine → récompense) montre que des repères contextuels stables automatisent le démarrage et réduisent la dépendance à la motivation.',
      action:
        'Associez un repère (casque, verre d’eau, minuteur DeepWork) à chaque bloc de concentration profonde.',
    },
    'switch-batch-shallow': {
      title: 'Regrouper le travail superficiel en deux fenêtres',
      summary:
        'Traitez messages, e-mails et administration dans deux fenêtres bornées au lieu de les laisser fragmenter les blocs de concentration profonde.',
      evidence:
        'Recherche sur le changement de tâche (Leroy, 2009) : les résidus d’attention persistent après une interruption et se reconcentrer peut prendre plusieurs minutes ; moins de changements préservent plus de concentration réelle.',
      action:
        'Définissez deux fenêtres de 15 à 25 minutes pour le travail superficiel et gardez les blocs entre elles sans changement de tâche.',
    },
    'switch-capture-open-loops': {
      title: 'Capturer les boucles ouvertes au lieu de les poursuivre',
      summary:
        'Gardez une note près de vous pendant la concentration ; lorsqu’une pensée sans rapport arrive, écrivez-la et revenez au bloc.',
      evidence:
        'Effet Zeigarnik : les intentions inachevées restent actives en mémoire. Les externaliser libère l’attention sans agir immédiatement sur chacune.',
      action:
        'Notez la prochaine pensée distrayante plutôt que de basculer dessus ; traitez-la dans la prochaine fenêtre de travail superficiel.',
    },
    'energy-peak-matching': {
      title: 'Placer le travail le plus exigeant à votre pic d’énergie',
      summary:
        'Planifiez les blocs les plus exigeants pendant vos heures les plus fortes et laissez l’administration aux périodes de moindre énergie.',
      evidence:
        'La recherche sur l’heure de la journée et les chronotypes montre que la vigilance et le contrôle exécutif varient ; aligner la demande sur la capacité améliore le rendement horaire.',
      action:
        'Déplacez l’étape ouverte la plus prioritaire dans votre fenêtre de pic d’énergie sélectionnée.',
    },
    'energy-recover-before-depletion': {
      title: 'Récupérer avant l’épuisement, pas après',
      summary:
        'Prenez une courte pause avant que la concentration continue ne dépasse votre seuil, même lorsque le travail semble couler.',
      evidence:
        'La recherche sur la restauration de l’attention et les rythmes ultradiens montre qu’une brève récupération prévient le lent déclin de la qualité de concentration.',
      action: 'Levez-vous, regardez au loin et bougez quelques minutes entre les blocs.',
    },
    'energy-sustainable-ceiling': {
      title: 'Garder un plafond quotidien durable de concentration profonde',
      summary:
        'Protégez un nombre reproductible d’heures de concentration au lieu d’emprunter sur demain avec une journée marathon épuisante.',
      evidence:
        'La recherche sur la pratique délibérée montre que l’amélioration durable vient d’une pratique quotidienne limitée et bien récupérée plutôt que de journées extrêmes occasionnelles.',
      action:
        'Si une journée s’allonge, arrêtez-vous à la pause suivante et déplacez les blocs restants à demain.',
    },
    'recovery-shutdown-ritual': {
      title: 'Clore la journée par un rituel de fermeture',
      summary:
        'Écrivez le premier bloc de demain et une courte liste des réalisations pour que le travail inachevé cesse de réclamer votre attention après les heures.',
      evidence:
        'Les objectifs inachevés restent mentalement actifs jusqu’à ce qu’un plan concret existe ; un rituel de clôture réduit la rumination et facilite la reprise le lendemain.',
      action:
        'Avant de fermer DeepWork, vérifiez le premier bloc ouvert de demain et notez une chose qui a avancé.',
    },
  },
};

export const AI_TIP_IDS: readonly string[] = [
  'timebox-first-move',
  'timebox-big-three',
  'environment-single-task-setup',
  'environment-focus-ritual',
  'switch-batch-shallow',
  'switch-capture-open-loops',
  'energy-peak-matching',
  'energy-recover-before-depletion',
  'energy-sustainable-ceiling',
  'recovery-shutdown-ritual',
];

/** All glossary labels keyed by term id. */
export function glossaryTerms(): ReadonlyArray<GlossaryTerm> {
  return AI_GLOSSARY;
}

/** Phrases grouped by source field for lookup parity tests. */
export function allAiPhrases(): ReadonlyArray<AiPhraseEntry> {
  return AI_PHRASES;
}
