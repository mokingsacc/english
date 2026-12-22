// The connector's tool registry: every tool is one file in mcp/tools/ that default-exports {name, title, description,
// inputSchema, annotations, run(ctx, args)}; this list is the order tools/list shows them. Adding a tool is one file and
// one line here. A tool may give its description and inputSchema as getters (the object tools read the kinds registry,
// export_link the exports registry), so tools/list is built each time it is asked for.
import getProject from './tools/get_project.js';
import getOption from './tools/get_option.js';
import getObjects from './tools/get_objects.js';
import changeOption from './tools/change_option.js';
import changeLegs from './tools/change_legs.js';
import addOption from './tools/add_option.js';
import addObjects from './tools/add_objects.js';
import changeObjects from './tools/change_objects.js';
import moveObjects from './tools/move_objects.js';
import removeObjects from './tools/remove_objects.js';
import compareOptions from './tools/compare_options.js';
import sweep from './tools/sweep.js';
import undo from './tools/undo.js';
import setSite from './tools/set_site.js';
import siteFromMaps from './tools/site_from_maps.js';
import newProject from './tools/new_project.js';
import exportLink from './tools/export_link.js';
import findDesign from './tools/find_design.js';
import impact from './tools/impact.js';
import runCommands from './tools/run_commands.js';
import seeDrawing from './tools/see_drawing.js';
import changeSettings from './tools/change_settings.js';
import editProject from './tools/edit_project.js';
import bugs from './tools/bugs.js';

export const TOOLS = [getProject, getOption, getObjects, changeOption, changeLegs, addOption, addObjects, changeObjects, moveObjects,
  removeObjects, runCommands, compareOptions, sweep, findDesign, impact, seeDrawing, changeSettings, editProject, undo, setSite, siteFromMaps,
  newProject, exportLink, bugs];
export const LIST_MAX = 36_000;   // characters of tools/list (a test holds it under this)

const BY_NAME = new Map(TOOLS.map(t => [t.name, t]));
export const toolByName = name => BY_NAME.get(name) || null;

// What tools/list sends: the MCP fields only, read now (a getter reads its registry as it stands).
const LISTED = ['name', 'title', 'description', 'inputSchema', 'annotations'];
export const listTools = () => TOOLS.map(t => Object.fromEntries(LISTED.filter(k => t[k] !== undefined).map(k => [k, t[k]])));
