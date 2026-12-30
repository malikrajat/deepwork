import type { IconName } from '../../shared/components/icon/icon.component';

/** One row in the dashboard command palette. */
export interface DashboardCommand {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  group: DashboardCommandGroup;
  icon: IconName;
  shortcut?: string;
  run: () => void;
}

export type DashboardCommandGroup = 'Timer' | 'Tasks' | 'Pages' | 'Help';

/** Catalogue key suffix for each palette group heading. */
export const DASHBOARD_COMMAND_GROUP_KEYS: Record<DashboardCommandGroup, string> = {
  Timer: 'timer',
  Tasks: 'tasks',
  Pages: 'pages',
  Help: 'help',
};

export interface DashboardCommandGroupView {
  group: DashboardCommandGroup;
  label: string;
  items: Array<{ command: DashboardCommand; index: number }>;
}

/**
 * Ranks commands against the palette query. Lower is better: an exact label
 * match outranks a prefix, then a substring, then keywords, then the hint.
 */
function commandRank(command: DashboardCommand, query: string): number {
  const label = command.label.toLowerCase();
  if (label === query) return 0;
  if (label.startsWith(query)) return 1;
  if (label.includes(query)) return 2;
  if (command.keywords.toLowerCase().includes(query)) return 3;
  if (command.hint.toLowerCase().includes(query)) return 4;
  return Number.POSITIVE_INFINITY;
}

export function filterDashboardCommands(
  commands: readonly DashboardCommand[],
  query: string,
): DashboardCommand[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...commands];
  return commands
    .map((command) => ({ command, rank: commandRank(command, normalized) }))
    .filter((entry) => Number.isFinite(entry.rank))
    .sort((a, b) => a.rank - b.rank)
    .map((entry) => entry.command);
}

/**
 * Splits filtered commands into labelled groups in first-appearance order. `index`
 * is the row's position in the painted (flattened) order the arrow keys move
 * through; headings are presentation only.
 */
export function groupDashboardCommands(
  commands: readonly DashboardCommand[],
  labelFor: (group: DashboardCommandGroup) => string,
): DashboardCommandGroupView[] {
  const order: DashboardCommandGroup[] = [];
  for (const command of commands) {
    if (!order.includes(command.group)) order.push(command.group);
  }
  let index = 0;
  return order
    .map((group) => ({
      group,
      label: labelFor(group),
      items: commands
        .filter((command) => command.group === group)
        .map((command) => ({ command, index: index++ })),
    }))
    .filter((group) => group.items.length > 0);
}
