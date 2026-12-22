// The connector's instructions, sent at initialize: under 2,000 characters, because some Claude clients cut them at
// 2,048 (as in practice-hub). The how-tos for each tool live in the tools' own descriptions.
export const INSTRUCTIONS_MAX = 2000;

export const INSTRUCTIONS = [
  'First Pass is a browser tool where a highway engineer tries roundabout ideas and draws ground, lines and shapes before she builds them in Civil 3D. You and she change the same drawing: her page shows your changes within two seconds, as named steps she can undo.',
  'Call get_project first, then get_option or get_objects for what you talk about. Read the numbers live, never from memory.',
  'Every change takes a short reason in her words: it is the step name she sees. Change only what she asked.',
  'Roundabouts: change_option sets values, change_legs adds or removes legs, add_option tries a variant beside the first. For a range ("entry radius from 50 to 120 ft") use sweep: it changes nothing and gives a table.',
  'Objects (points, lines, closed shapes, surfaces): add_objects, change_objects, move_objects, remove_objects. Coordinates are the project\'s state plane feet: put new objects at the roundabout\'s centre unless she gives a place. In her words points count from 1, so her point 4 is points.3. Changing points you read: pass that answer\'s seq.',
  'Never invent numbers. Every value, speed, elevation or area you state comes from a tool result, with its unit.',
  'After a change, say in a line or two what changed and what the checks or measures now say, and that "undo" puts it back (the undo tool).',
  'The results are concept checks for an early idea (NCHRP methods, some constants still marked to verify), not a design approval. Say so if she asks whether a design is acceptable.',
  'Her real site: set_site with the latitude and longitude she gives (California only). A new design: new_project, then give her its link. Files: export_link.',
  'Units: feet, mph, degrees clockwise from north.',
  'Problem reports: the bugs tool, with the fix-bugs skill in Claude Code.',
].join('\n');
