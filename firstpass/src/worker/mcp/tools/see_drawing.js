// Connector tool see_drawing: a picture of the plan, drawn by her open page as it prints (public/js/app/asks/picture.js), so the
// chat can look at what it made.
import { PROJECT_ARG, OPTION_ARG, projectFor, parseDoc, optionOf } from '../common.js';
import { READ_ONLY } from '../annotations.js';
import { askPage } from '../page.js';

export default {
  name: 'see_drawing',
  title: 'See the drawing',
  description: 'A picture of the plan, north up, to look at yourself: after drawing or changing several things, and when she says something looks wrong. show: roundabout (default), all, or a leg\'s or an object\'s id; or box, in state plane ft. Measure with the other tools, never from the picture.',
  inputSchema: {
    type: 'object',
    properties: {
      project: PROJECT_ARG,
      option: OPTION_ARG,
      show: { type: 'string', maxLength: 20 },
      box: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'number' }, description: '[x0, y0, x1, y1].' },
      trucks: { type: 'boolean', description: 'true: the worst turn of each truck drawn too.' },
    },
    required: ['option'],
    additionalProperties: false,
  },
  annotations: READ_ONLY,
  async run(ctx, args) {
    const row = await projectFor(ctx, args), opt = optionOf(parseDoc(row), args.option);
    const a = await askPage(ctx, row, 'picture', { option: opt.id, show: args.show ?? 'roundabout', ...(args.box ? { box: args.box } : {}), trucks: !!args.trucks });
    return {
      text: `${opt.name} from x ${a.box.x0} to ${a.box.x1} and y ${a.box.y0} to ${a.box.y1} (state plane feet), north up. The picture is ${a.box.x1 - a.box.x0} ft wide.`,
      data: { project: { id: row.id, seq: a.seq }, option: opt.id, box: a.box },
      content: [{ type: 'image', data: a.image.data, mimeType: a.image.type }],
    };
  },
};
