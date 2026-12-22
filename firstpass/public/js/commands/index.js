// The commands registry. Each command is { name, aliases, description, ribbon, menu?, qat?, transparent?, noRepeat?,
// follow?, hidden?, run(ctx) }; the ribbon, the quick access toolbar, the command line (and its autocomplete), HELP and
// the right-click menus are all made from this list. A file default-exports one command, or a list of small ones that
// belong together. A new command is one entry in such a list, or one file plus one line here.
//   ribbon: { tab, panel, label, icon, size: 'large' | 'small', args?, data?, flyout? } or a list of them; the tabs and
//   their panels are in ui/ribbon.js TABS. flyout: [{ label, icon, args?, data?, command? }]; command: another one's name.
//   menu: { when: 'any' | 'round' | 'leg' | 'object', label, args?, kinds?, group? } or a list (ui/context-menu.js).
import drawLines from './draw-lines.js';
import drawCurves from './draw-curves.js';
import text from './text.js';
import point from './point.js';
import alignment from './alignment.js';
import profile from './profile.js';
import modify from './modify.js';
import editLines from './edit-lines.js';
import clipboard from './clipboard.js';
import inquiry from './inquiry.js';
import select from './select.js';
import layer from './layer.js';
import icd from './icd.js';
import site from './site.js';
import siteData from './site-data.js';
import leg from './leg.js';
import fitLegs from './fit-legs.js';
import grading from './grading.js';
import zoom from './zoom.js';
import pan from './pan.js';
import u from './u.js';
import redo from './redo.js';
import option from './option.js';
import rename from './rename.js';
import properties from './properties.js';
import check from './check.js';
import trucks from './trucks.js';
import compare from './compare.js';
import impact from './impact.js';
import limits from './limits.js';
import plot from './plot.js';
import exportFile from './export.js';
import regen from './regen.js';
import help from './help.js';
import newProject from './new.js';
import open from './open.js';
import qsave from './qsave.js';
import saveas from './saveas.js';
import checkmyself from './checkmyself.js';
import report from './report.js';
import toolspace from './toolspace.js';
import settings from './settings.js';
import panorama from './panorama.js';
import deleteoption from './deleteoption.js';
import surface from './surface.js';
import importFile from './import.js';
import elevation from './elevation.js';
import view3d from './view3d.js';
import plan from './plan.js';

/** In the order the ribbon's panels and the menus list them. */
export const COMMANDS = [
  toolspace, properties, panorama, point, surface, alignment, profile, leg, fitLegs, icd, grading, option, site, siteData, drawLines, drawCurves, text, modify, editLines, layer,
  clipboard, importFile, select, inquiry, zoom, pan, view3d, plan, regen, elevation, rename, deleteoption, check, trucks, impact, limits, compare, exportFile, plot,
  u, redo, newProject, open, qsave, saveas, settings, help, checkmyself, report,
].flat();

/** Every ribbon entry of every command, as a flat list: [{ command, tab, panel, label, icon, size, args, flyout }]. */
export function ribbonEntries(commands = COMMANDS) {
  const out = [];
  for (const c of commands) {
    const list = Array.isArray(c.ribbon) ? c.ribbon : c.ribbon ? [c.ribbon] : [];
    for (const r of list) out.push({ size: 'small', args: [], ...r, command: c.name });
  }
  return out;
}
