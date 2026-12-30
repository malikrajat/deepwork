import { describe, it, expect } from 'vitest';
import {
  DASHBOARD_COMMAND_GROUP_KEYS,
  filterDashboardCommands,
  groupDashboardCommands,
  type DashboardCommand,
} from '../../src/app/pages/dashboard/dashboard-commands';

function command(overrides: Partial<DashboardCommand> & { id: string }): DashboardCommand {
  return {
    label: overrides.id,
    hint: '',
    keywords: '',
    group: 'Timer',
    icon: 'play',
    run: () => undefined,
    ...overrides,
  };
}

describe('dashboard command palette logic', () => {
  const pause = command({
    id: 'pause',
    label: 'Pause',
    hint: 'Focus',
    keywords: 'stop hold',
    group: 'Timer',
    icon: 'pause',
  });
  const reset = command({
    id: 'reset',
    label: 'Reset cycle',
    hint: 'Restart',
    keywords: 'timer restart',
    group: 'Timer',
    icon: 'reset',
  });
  const tasks = command({
    id: 'tasks',
    label: 'Open tasks',
    hint: 'Board work',
    keywords: 'board page',
    group: 'Pages',
    icon: 'tasks',
  });
  const shortcuts = command({
    id: 'shortcuts',
    label: 'Keyboard shortcuts',
    hint: 'Keys help',
    keywords: 'accessibility',
    group: 'Help',
    icon: 'keyboard',
  });
  const all = [pause, reset, tasks, shortcuts];

  it('returns every command unchanged for a blank query', () => {
    expect(filterDashboardCommands(all, '')).toEqual(all);
    expect(filterDashboardCommands(all, '   ')).toEqual(all);
  });

  it('ranks exact label, prefix, substring, keywords and hint in that order', () => {
    const exact = command({ id: 'exact', label: 'Focus' });
    const prefix = command({ id: 'prefix', label: 'Focus timer' });
    const substring = command({ id: 'substring', label: 'Deep focus' });
    const keyword = command({ id: 'keyword', label: 'Other', keywords: 'focus' });
    const hint = command({ id: 'hint', label: 'Another', hint: 'start focus' });
    const unrelated = command({ id: 'unrelated', label: 'Settings', hint: 'preferences' });

    const result = filterDashboardCommands(
      [unrelated, hint, keyword, substring, prefix, exact],
      '  FOCUS ',
    );

    expect(result.map((entry) => entry.id)).toEqual([
      'exact',
      'prefix',
      'substring',
      'keyword',
      'hint',
    ]);
  });

  it('filters out commands that do not match anywhere', () => {
    expect(filterDashboardCommands(all, 'zzz').map((entry) => entry.id)).toEqual([]);
    expect(filterDashboardCommands(all, 'reset').map((entry) => entry.id)).toEqual(['reset']);
    expect(filterDashboardCommands(all, 'stop').map((entry) => entry.id)).toEqual(['pause']);
  });

  it('groups in first-appearance order with a painted flat index', () => {
    const groups = groupDashboardCommands([pause, tasks, reset, shortcuts], (group) =>
      group.toUpperCase(),
    );

    expect(groups.map((group) => group.group)).toEqual(['Timer', 'Pages', 'Help']);
    expect(groups.map((group) => group.label)).toEqual(['TIMER', 'PAGES', 'HELP']);
    expect(groups[0].items.map((entry) => [entry.command.id, entry.index])).toEqual([
      ['pause', 0],
      ['reset', 1],
    ]);
    expect(groups[1].items.map((entry) => [entry.command.id, entry.index])).toEqual([['tasks', 2]]);
    expect(groups[2].items.map((entry) => [entry.command.id, entry.index])).toEqual([
      ['shortcuts', 3],
    ]);
    expect(groupDashboardCommands([], (group) => group)).toEqual([]);
  });

  it('keeps the catalogue key for each palette group', () => {
    expect(DASHBOARD_COMMAND_GROUP_KEYS).toEqual({
      Timer: 'timer',
      Tasks: 'tasks',
      Pages: 'pages',
      Help: 'help',
    });
  });
});
