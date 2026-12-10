/** Random ids without relying on browser `crypto` (core must stay environment-free). */
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

export function newId(length = 16): string {
  let id = ''
  for (let i = 0; i < length; i++) id += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]
  return id
}
