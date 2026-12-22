import type { HelpStep } from './GuidedHelp';

/** Prepared with the deferred overlay before opening. Selectors refer to live UI, never demo data. */
export const helpTours: Record<'dashboard' | 'calculator', HelpStep[]> = {
  dashboard: [
    {
      title: 'Match history', target: '.match-list',
      summary: 'Review, sort and update your previous matches.',
      details: [
        { title: 'Sort', text: 'Click a column heading for high-to-low order, again for low-to-high, and again to restore the original order.', target: '.match-header' },
        { title: 'Match details', text: 'Click a match row to expand its date, opponent/player and notes. Click it again to collapse.', target: '.match-entry .match-row' },
        { title: 'Edit', text: 'Use the pencil to edit a recorded game. The edit form also lets you delete it.', target: '.match-entry .icon-button' },
      ],
    },
    {
      title: 'Add match and search', target: '.history-search, .add-match-button', targetBounds: 'border-box',
      summary: 'Record a new game or narrow the match history and the scoring data shown for it.',
      details: [
        { title: 'Add match', text: 'Record a new game with its scores, teams, date and notes. Desktop storage must be available to save.', target: '.add-match-button' },
        { title: 'Search', text: 'Find matches by teams, opponents, maps and operations. The displayed scoring data follows your search.', target: '.history-search' },
      ],
    },
    {
      title: 'Scoring data', target: '.scoring-data-section, .scoring-data-section > h2',
      targetBounds: 'border-box', outlinePadding: { horizontal: 18, vertical: 18 },
      outlineRightBoundary: '.history-panel',
      summary: 'Compare average scores for the matches currently included by your search and team filter.',
      details: [
        { title: 'Tac Op and Crit Op', text: 'Compare the average points and number of recorded games for each operation. A dash means no recorded games, not a score of zero.', target: '.operation-charts--history > .operation-chart' },
        { title: 'Category averages', text: 'Compare your average scores across scoring categories.', target: '[aria-labelledby="history-category-average"]' },
        { title: 'Primary score', text: 'Compare average primary points by category, together with the number of games behind each average.', target: '[aria-labelledby="history-primary-score"]' },
      ],
    },
    {
      title: 'Calculator and team filter', target: '.team-filter, .calculator-button', targetBounds: 'border-box',
      summary: 'Focus match history and analytics on a team, or open the probability calculator in another window.',
      details: [
        { title: 'Team filter', text: 'Choose a team to focus both match history and analytics, or select All teams to return to the overall view.', target: '.team-filter' },
        { title: 'Calculator', text: 'Open or close the probability calculator window without leaving your match history. Its configured shortcut also closes the embedded calculator when that window has focus. Browser preview opens a separate tab.', target: '.calculator-button' },
      ],
    },
    {
      title: 'Game activity', target: '.activity-graph',
      summary: 'Explore when your recorded games took place across the timeline.',
      details: [
        { title: 'Activity timeline', text: 'Each cell represents a week of recorded games. Hover a cell for its count; scroll or drag the timeline to see other recorded years.', target: '.activity-graph' },
      ],
    },
    {
      title: 'Top charts of analytics', target: '.analytics-top-row',
      summary: 'Compare match results and leading teams and scoring choices. Analytics follows your history search and team filter.',
      details: [
        { title: 'Match results', text: 'See wins, draws and losses. Win rate uses decided games only: wins divided by wins plus losses.', target: '.analytics-section--match-results' },
        { title: 'Category leaders', text: 'Compare the leading team and scoring choices. Hover or focus values for ranking and sample details; insufficient data is shown explicitly.', target: '.analytics-section--category-leaders' },
      ],
    },
    {
      title: 'Team performance', target: '.analytics-section--team-performance',
      summary: 'Compare the number of games and win rate across the teams in your match history.',
      details: [
        { title: 'Team performance', text: 'Compare games played and win rate for each team. This chart is hidden when the filter is already focused on a single team.', target: '.analytics-section--team-performance' },
      ],
    },
    {
      title: 'Team-specific analytics', target: '.analytics-section--team-summary',
      summary: 'Compare teams, then inspect the results and matchups for an individual team.',
      details: [
        { title: 'Team summary', text: 'Each row shows games, win rate, the win–draw–loss record and the best scoring choices. Hover or focus values for more detail.', target: '.team-card .team-card-row' },
        { title: 'Expand a team', text: 'Click a team row or its plus button to reveal opponent matchups and team scoring charts. Click again to collapse. A filtered team expands automatically.', target: '.team-card .icon-button' },
        { title: 'Matchups and scoring', text: 'Expanded rows compare results against each opponent. Team scoring charts include only operations with recorded games; for a filtered team, use the main Scoring data charts.', target: '.matchup-list' },
      ],
    },
  ],
  calculator: [
    {
      title: 'Tabs', target: '.calculator-tabs',
      summary: 'Keep separate calculator setups without replacing your current one.',
      details: [
        { title: 'Switch setups', text: 'Click a tab to return to its inputs and results. Automatic titles summarize the setup; you can also give a tab your own name.', target: '.calculator-tab' },
        { title: 'New calculator', text: 'Create another independent setup. Each tab keeps its own Shoot/Fight mode and attacks.', target: '.calculator-add-tab' },
        { title: 'Rename and duplicate', text: 'Right-click a tab (or use the keyboard context-menu key) to rename it or duplicate its setup. Enter saves an inline rename; Escape cancels.', target: '.calculator-tab-wrapper' },
        { title: 'Reorder and close', text: 'Drag tabs to reorder them. Use a tab’s close button to remove it; the final remaining tab cannot be closed.', target: '.calculator-tab-close' },
      ],
    },
    {
      title: 'Main calculator', target: '.calculator-attacks-zone',
      summary: 'Choose Shoot or Fight, set the combat profiles and rules, then manage the attacks or fights included in the calculation.',
      details: [
        { title: 'Shoot and Fight', text: 'Use the mode switch in the first section header to choose shooting or fighting. The inputs and resulting probabilities follow the selected mode.', target: '.calculator-mode-toggle' },
        { title: 'Profiles and rules', text: 'For Shoot, choose saved profiles or edit Shooter and Target inputs. Fight uses Fighter and Retaliator weapon profiles; either swap button exchanges both sides across all fights, including shared health and strategies. Set stats, rerolls and special rules here.', target: '.calculator-profile-columns, .calculator-fight-columns' },
        { title: 'Manage attacks', text: 'Use Add attack to add another shooting attack, or Add fight in Fight mode. Each section can be reset or duplicated; Delete removes it when more than one section remains. Enable or disable additional sections and set repeated uses in the section header.', target: '.calculator-section-actions, .calculator-add-section' },
      ],
    },
    {
      title: 'Dice probabilities', target: '.calculator-dice-host', contentTarget: '.calculator-dice-probability-toy',
      summary: 'Ask a simple dice question independently of the combat calculation.',
      details: [
        { title: 'Amount of dice', text: 'Choose how many six-sided dice to throw.', target: '.calculator-dice-count-line' },
        { title: 'At least', text: 'Choose the minimum number of dice that must satisfy your comparison. This cannot exceed the number thrown.', target: '.calculator-dice-required' },
        { title: 'Comparison and face', text: 'Choose a comparison and die face. For example, at least two dice greater than or equal to 5 counts rolls of 5 or 6.', target: '.calculator-dice-question-content' },
        { title: 'Probability', text: 'The percentage updates immediately as you change the question. It does not modify your attack inputs.', target: '.calculator-dice-result' },
      ],
    },
    {
      title: 'Analytics', target: '.calculator-results-zone',
      summary: 'Read the probabilities calculated from your current setup. Shoot and Fight show the results relevant to that mode.',
      details: [
        { title: 'Summary', text: 'Shoot shows the target’s kill probability and expected remaining health. Fight shows death probability and expected health for both Fighter and Retaliator.', target: '.calculator-result-summary' },
        { title: 'Per attack details', text: 'Expand this section to inspect the intermediate results for enabled attacks and repeated uses.', target: '.calculator-intermediate-results' },
        { title: 'Health distribution', text: 'See the probability of each ending health value. After closing help, hover or focus a health row to see the combined chance of that value or lower.', target: '.calculator-health-chart' },
        { title: 'Updating results', text: 'Results recalculate when inputs change. A loading or error message is not a completed result; some details appear only once a calculation finishes.', target: '.calculator-results' },
      ],
    },
  ],
};
