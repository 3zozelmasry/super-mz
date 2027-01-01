// Checks tool arguments against their schema, so the tools themselves can trust what they get.

const kindOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
const A = { number: 'a number', string: 'a text', boolean: 'true or false', array: 'a list', object: 'an object' };

/** Some clients send numbers, lists and booleans as text. Read them the way they were meant. */
function lenient(value, types) {
  if (typeof value !== 'string' || types.includes('string')) return value;
  const text = value.trim();
  if (types.includes('number') && text !== '' && Number.isFinite(+text)) return +text;
  if (types.includes('boolean') && /^(true|false)$/i.test(text)) return text.toLowerCase() === 'true';
  if ((types.includes('array') && text.startsWith('[')) || (types.includes('object') && text.startsWith('{'))) {
    try { return JSON.parse(text); } catch { /* reported as a wrong type below */ }
  }
  return value;
}

function check(value, schema, name) {
  if (schema.anyOf) {
    const fits = schema.anyOf.find((s) => s.type === kindOf(value));
    return fits ? check(value, fits, name) : check(value, schema.anyOf[0], name);
  }
  const types = [].concat(schema.type ?? kindOf(value));
  const v = lenient(value, types);
  const kind = kindOf(v);
  if (!types.includes(kind) || (kind === 'number' && !Number.isFinite(v))) throw new Error(`${name} must be ${types.map((t) => A[t]).join(' or ')}`);
  if (schema.enum && !schema.enum.includes(v)) throw new Error(`${name} must be one of: ${schema.enum.join(', ')}`);
  if (kind === 'array') {
    if (v.length < (schema.minItems ?? 0) || v.length > (schema.maxItems ?? Infinity)) {
      throw new Error(`${name} must have ${schema.minItems === schema.maxItems ? schema.minItems : `${schema.minItems ?? 0} to ${schema.maxItems}`} entries`);
    }
    return schema.items ? v.map((x, i) => check(x, schema.items, `${name}[${i}]`)) : v;
  }
  return kind === 'object' && schema.properties ? checkObject(v, schema, `${name}.`) : v;
}

function checkObject(args, schema, prefix) {
  const known = Object.keys(schema.properties);
  const out = {};
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null) continue; // "not given"
    if (!known.includes(key)) throw new Error(`there is no argument ${prefix}${key}. Possible: ${known.join(', ')}`);
    out[key] = check(value, schema.properties[key], prefix + key);
  }
  for (const key of schema.required ?? []) if (out[key] === undefined) throw new Error(`${prefix}${key} is required`);
  return out;
}

/** Returns a checked copy of `args`, or throws with a sentence that says what to change. */
export function checkArguments(args, schema) {
  if (kindOf(args) !== 'object') throw new Error('the arguments must be an object');
  return checkObject(args, schema, '');
}

// Short forms for the schemas.
export const text = (description, more) => ({ type: 'string', description, ...more });
export const number = (description) => ({ type: 'number', description });
export const flag = (description) => ({ type: 'boolean', description });
export const time = (description) => ({ type: ['number', 'string'], description });
export const box = (description) => ({ type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4, description });
