// SETTINGS: opens the Settings tab of the Toolspace, the design criteria: every limit, where it comes from, editable for this
// project.
export default {
  name: 'SETTINGS',
  aliases: ['RULES', 'CRITERIA'],
  description: 'Opens the design criteria: every limit of the standards, its page, and your own value for this project.',
  ribbon: [{ tab: 'manage', panel: 'Settings', label: 'Design Criteria', icon: 'settings', size: 'large' }],
  async run(ctx) { ctx.ui.toolspace.show('settings'); },
};
