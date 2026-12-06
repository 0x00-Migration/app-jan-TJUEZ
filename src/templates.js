// Prompt templates: text with {fields} that are filled in when the template is used.
const FIELD = /\{([\p{L}\p{N}_]+)\}/gu

export function fieldsOf(text) {
  return [...new Set([...text.matchAll(FIELD)].map((match) => match[1]))]
}

export function fillTemplate(text, values) {
  return text.replace(FIELD, (all, name) => (Object.hasOwn(values, name) ? String(values[name]) : all))
}
