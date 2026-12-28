// Expose JSON tool definitions and a narrow dispatcher, never the editor's command registry.
const text = { type: 'string', maxLength: 32767 }
const cell = { type: 'string', pattern: '^[A-Z]{1,3}[1-9][0-9]{0,6}$' }

function tool(name, description, properties, run) {
  return { name, description, inputSchema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false }, run }
}

function validate({ properties, required }, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length !== required.length) {
    throw new TypeError('Expected exactly: ' + required.join(', '))
  }
  for (const key of required) {
    const value = args[key]
    const rule = properties[key]
    const valid = rule.type === 'integer'
      ? Number.isSafeInteger(value) && value >= rule.minimum
      : typeof value === 'string' && !value.includes('\0') && value.length >= (rule.minLength ?? 0)
        && value.length <= (rule.maxLength ?? 32767) && (!rule.pattern || new RegExp(rule.pattern).test(value))
    if (!Object.hasOwn(args, key) || !valid) throw new TypeError('Invalid ' + key)
  }
}

export function createAgent(engine, run) {
  const commands = {
    wordcraft: [
      tool('read_document', 'Read the document body as plain text.', {}, ({ execute }) => execute('document.text', { story: 'body' })),
      tool('replace_text', 'Replace every case-sensitive literal match, including headers, footers, notes and text boxes.',
        { find: { ...text, minLength: 1 }, replacement: { ...text, maxLength: 256 } }, ({ execute }, { find, replacement }) =>
          execute('edit.replaceAll', { text: find, with: replacement, matchCase: true, special: false, regex: false,
            wildcards: false, wholeWord: false, matchPrefix: false, matchSuffix: false, ignorePunct: false, ignoreSpace: false })),
      tool('insert_text', 'Insert at the current cursor, replacing any selection.', { text: { ...text, minLength: 1 } },
        ({ execute }, { text }) => execute('text.insert', { text, raw: true })),
    ],
    gridcraft: [
      tool('read_cell', 'Read a cell on the active worksheet using an A1 address.', { cell }, async ({ execute }, { cell }) => {
        const { value } = await execute('cell.get', { cell })
        return { cell, value }
      }),
      tool('set_cell', 'Type a value in the active worksheet. Numbers and dates are inferred. Formulas are disabled.',
        { cell, text: { ...text, pattern: '^(?!\\s*[=+@-])' } }, ({ execute }, { cell, text }) => execute('cell.set', { cell, input: text })),
    ],
    deckcraft: [
      tool('read_document', 'Read slide titles and speaker notes.', {}, async ({ api }) => {
        const { slides } = await api.docInspect()
        return { slides: slides.map(({ title, notes }) => ({ title, notes })) }
      }),
      tool('set_notes', 'Replace speaker notes on a slide, numbered from 1.',
        { slide: { type: 'integer', minimum: 1 }, text }, ({ execute }, { slide, text }) => execute('slide.notes', { index: slide - 1, text })),
    ],
    pdfcraft: [
      tool('read_document', 'Read page count and current page.', {}, ({ state }) => ({ pages: state.pages, page: state.page })),
      tool('insert_blank_page', 'Insert a blank page after the current page or selection.', {}, ({ execute }) => execute('page.insert_blank')),
    ],
  }[engine]
  return {
    tools: structuredClone(commands.map(({ run, ...definition }) => definition)),
    async call(name, args = {}) {
      const command = commands.find(tool => tool.name === name)
      if (!command) throw new Error('Unsupported tool')
      const input = structuredClone(args)
      validate(command.inputSchema, input)
      return run(context => command.run(context, input))
    },
  }
}
