// Input checks for API routes. Anything that does not match is refused, never repaired.
import { UserError } from './http.js';

/** @param {unknown} v @param {string} name @param {number} min @param {number} max */
export function int(v, name, min, max) {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max)
    throw new UserError(`${name} has to be a whole number from ${min} to ${max}`);
  return v;
}
/** @param {unknown} v @param {string} name @param {RegExp} pattern @param {number} [max] */
export function text(v, name, pattern, max = 200) {
  if (typeof v !== 'string' || !v || v.length > max || !pattern.test(v)) throw new UserError(`${name} is not valid`);
  return v;
}
/** @template {string} T @param {unknown} v @param {string} name @param {readonly T[]} options @returns {T} */
export function oneOf(v, name, options) {
  if (!options.includes(/** @type {T} */ (v))) throw new UserError(`${name} has to be one of ${options.join(', ')}`);
  return /** @type {T} */ (v);
}
/** @template T @param {unknown} v @param {string} name @param {number} min @param {number} max @param {(item: unknown) => T} check @returns {T[]} */
export function list(v, name, min, max, check) {
  if (!Array.isArray(v) || v.length < min || v.length > max)
    throw new UserError(`${name} needs ${min} to ${max} entries`);
  return v.map(check);
}
/** Host names and IP addresses only: no schemes, ports, paths, spaces or option-like values. @param {unknown} v */
export function hostname(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  const name =
    /^(?=.{1,253}\.?$)(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9])?)(?:\.[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9])?)*\.?$/i;
  const ipv6 = /^[0-9a-f:]{2,39}(?:%\d{1,5})?$/i;
  if (!(name.test(s) || (ipv6.test(s) && s.includes(':'))))
    throw new UserError('Enter a host name such as example.com or an IP address');
  return s;
}
