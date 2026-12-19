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
    'Terminé — {count} livrés.',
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
